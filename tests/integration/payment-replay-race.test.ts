import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import type Stripe from "stripe";

import { getDatabase, getDatabaseClient } from "@/db/client";
import { accessEntitlements } from "@/db/schema";
import {
  recordVerifiedStripeEvent,
  replayStripeInboxEvent,
} from "@/db/stripe-event-inbox";
import { updateTelegramAccessInDatabase } from "@/db/telegram-access";
import { processNextStripeWebhookInboxJob } from "@/lib/stripe-events/inbox-worker";

import { pauseSharedTableDdl } from "../helpers/postgres-locks";
import { createTestTelegramUserId } from "../helpers/telegram-user-id";
import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * A replayed event carries stored access fields over. Anything written to them while
 * the replay runs (a chat join, a revocation) must survive it.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 4, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

// The worker claims the next event of a type: no other file queues this one.
const EVENT_TYPE = "payment_intent.processing";
const JOINED_AT = new Date("2026-10-02T09:00:00.000Z");
const ENDS_AT = new Date("2026-11-02T09:00:00.000Z");
const REVOKED_AT = new Date("2026-10-03T09:00:00.000Z");

const createEvent = (paymentIntentId: string) =>
  ({
    api_version: "2026-07-29.basil",
    created: 1_790_928_000,
    data: {
      object: {
        amount: 5_000,
        currency: "eur",
        id: paymentIntentId,
        last_payment_error: null,
        metadata: {
          checkout_currency: "eur",
          checkout_locale: "en",
          checkout_session_id: `checkout_${paymentIntentId}`,
          customer_full_name: "Replay Race",
          offer_id: "off_4BcM9pR6tH1x",
          product_id: "prd_7VnL4kX2mQ8s",
        },
        object: "payment_intent",
        receipt_email: `${paymentIntentId}@example.test`,
        status: "succeeded",
      },
    },
    id: `evt_${paymentIntentId}`,
    livemode: false,
    object: "event",
    type: EVENT_TYPE,
  }) as unknown as Stripe.Event;

/** The last call to Stripe, after which only the write to the database is left. */
const createStripe = (duringLastCall: () => Promise<unknown> = async () => undefined) =>
  ({
    paymentIntents: {
      retrieve: async () => {
        await duringLastCall();
        return { latest_charge: null };
      },
    },
  }) as unknown as Stripe;

const processEvent = async (stripe: Stripe) => {
  const result = await processNextStripeWebhookInboxJob({
    eventTypes: [EVENT_TYPE],
    stripe,
  });
  assert.equal(result.status, "processed");
};

const readAccess = async (paymentIntentId: string) => {
  const [row] = await client`
    SELECT access.expires_at, access.revoked_at, access.starts_at, access.status,
      access.telegram_user_id, access.telegram_username
    FROM access_entitlements access
    JOIN purchases purchase ON purchase.id = access.purchase_id
    WHERE purchase.payment_intent_id = ${paymentIntentId}
  `;
  assert.ok(row);
  return { ...row };
};

/** Waits until some session is stuck on a row this transaction has changed. */
const waitForRowWaiter = async (holderPid: number) => {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const [row] = await client<{ waiting: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_locks waiting
        JOIN pg_locks held ON held.transactionid = waiting.transactionid
        WHERE NOT waiting.granted AND held.granted AND held.pid = ${holderPid}
      ) AS waiting
    `;
    if (row?.waiting) return;
    await delay(10);
  }
  assert.fail("The replay never waited for the row under change.");
};

/** A processed payment whose event waits for «Повторить» to run it once more. */
const withReplayedPayment = async (run: (paymentIntentId: string) => Promise<void>) => {
  const paymentIntentId = `pi_replay_race_${randomUUID()}`;
  const event = createEvent(paymentIntentId);
  try {
    await recordVerifiedStripeEvent({
      apiVersion: event.api_version ?? null,
      eventType: event.type,
      livemode: event.livemode,
      payload: event as unknown as Record<string, unknown>,
      stripeCreatedAt: new Date(event.created * 1_000),
      stripeEventId: event.id,
    });
    await processEvent(createStripe());
    await client`
      UPDATE stripe_events SET processing_status = 'failed'
      WHERE stripe_event_id = ${event.id}
    `;
    await replayStripeInboxEvent({ stripeEventId: event.id });
    await run(paymentIntentId);
  } finally {
    await client`DELETE FROM stripe_events WHERE stripe_event_id = ${event.id}`;
    await client`DELETE FROM purchases WHERE payment_intent_id = ${paymentIntentId}`;
    await client`DELETE FROM customers
      WHERE normalized_email = ${`${paymentIntentId}@example.test`}`;
  }
};

test("a chat join during a replay keeps its account, dates and status", async () => {
  await withReplayedPayment(async (paymentIntentId) => {
    const telegramUserId = createTestTelegramUserId();

    await processEvent(
      createStripe(() =>
        updateTelegramAccessInDatabase({
          accessWorkflow: "telegram-chat",
          deliveryChannel: "telegram",
          expiresAt: ENDS_AT,
          externalTargetType: "telegram_chat",
          initialStatus: "pending",
          paymentIntentId,
          startsAt: JOINED_AT,
          status: "activated",
          telegramUserId,
          telegramUsername: "replay_race",
          updatedAt: JOINED_AT,
        }),
      ),
    );

    assert.deepEqual(await readAccess(paymentIntentId), {
      expires_at: ENDS_AT,
      revoked_at: null,
      starts_at: JOINED_AT,
      status: "activated",
      telegram_user_id: telegramUserId,
      telegram_username: "replay_race",
    });
  });
});

test("a replay waits for a revocation under way and keeps it", async () => {
  await withReplayedPayment(async (paymentIntentId) => {
    const [purchase] = await client<{ id: string }[]>`
      SELECT id FROM purchases WHERE payment_intent_id = ${paymentIntentId}
    `;
    let replay: Promise<void> | undefined;

    await getDatabase().transaction(async (tx) => {
      await pauseSharedTableDdl(tx);
      await tx
        .update(accessEntitlements)
        .set({ revokedAt: REVOKED_AT, status: "revoked" })
        .where(eq(accessEntitlements.purchaseId, purchase!.id));
      const [holder] = await tx.execute<{ pid: number }>(
        sql`SELECT pg_backend_pid() AS pid`,
      );

      replay = processEvent(createStripe());
      await waitForRowWaiter(holder!.pid);
    });
    await replay;

    const access = await readAccess(paymentIntentId);
    assert.deepEqual(access.revoked_at, REVOKED_AT);
    assert.equal(access.status, "revoked");
  });
});
