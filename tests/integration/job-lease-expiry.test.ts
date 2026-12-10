import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import {
  claimNextStripeInboxEvent,
  recordVerifiedStripeEvent,
} from "@/db/stripe-event-inbox";
import {
  claimNextOutboxJob,
  enqueueOutboxJob,
  type OutboxJobKind,
  processNextOutboxJob,
} from "@/db/transactional-outbox";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * A worker that dies after taking a job (audit 2026-12-08, section 5): while its
 * two-minute lease runs nobody else takes the job; once the lease is over the next
 * worker takes it under a new lease and delivers it once; the dead worker's late
 * answer cannot overwrite the result. Same for the Stripe event inbox.
 * Test-only kinds and event types keep other files' workers away from these rows.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID();
const LEASE_KIND = `test_lease_expiry_${run.slice(0, 8)}` as OutboxJobKind;
const INBOX_TYPE = `inbox.lease_expiry.${run}`;

after(async () => {
  await client`DELETE FROM purchase_side_effects WHERE kind = ${LEASE_KIND}`;
  await client`DELETE FROM stripe_events WHERE event_type = ${INBOX_TYPE}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const MINUTE = 60_000;

const outboxRow = async (deduplicationKey: string) => {
  const [row] = await client<{ attempt_count: number; status: string }[]>`
    SELECT status, attempt_count FROM purchase_side_effects
    WHERE deduplication_key = ${deduplicationKey}`;
  return row;
};

test("an outbox job left by a dead worker is delivered once after its lease ends", async () => {
  const deduplicationKey = `lease-expiry/${run}/dead`;
  await enqueueOutboxJob({
    deduplicationKey,
    kind: LEASE_KIND,
    payload: { marker: "dead-worker" },
    provider: "resend",
  });
  const start = new Date();

  // The first worker takes the job and is never heard of again.
  const abandoned = await claimNextOutboxJob({ kinds: [LEASE_KIND], now: start });
  assert.ok(abandoned);

  let deliveries = 0;
  const deliver = async () => {
    deliveries += 1;
    return { externalMessageId: `msg_${deliveries}` };
  };

  const duringLease = await processNextOutboxJob({
    deliver,
    kinds: [LEASE_KIND],
    now: new Date(start.getTime() + MINUTE),
  });
  assert.equal(duringLease.status, "empty");
  assert.equal(deliveries, 0);

  const afterLease = await processNextOutboxJob({
    deliver,
    kinds: [LEASE_KIND],
    now: new Date(start.getTime() + 3 * MINUTE),
  });
  assert.equal(afterLease.status, "sent");
  assert.ok(
    afterLease.status === "sent" && afterLease.job.leaseToken !== abandoned.leaseToken,
  );

  const later = await processNextOutboxJob({
    deliver,
    kinds: [LEASE_KIND],
    now: new Date(start.getTime() + 10 * MINUTE),
  });
  assert.equal(later.status, "empty");
  assert.equal(deliveries, 1);
  assert.deepEqual(await outboxRow(deduplicationKey), {
    attempt_count: 2,
    status: "sent",
  });
});

test("a slow worker that answers after losing its lease changes nothing", async () => {
  const deduplicationKey = `lease-expiry/${run}/slow`;
  await enqueueOutboxJob({
    deduplicationKey,
    kind: LEASE_KIND,
    payload: { marker: "slow-worker" },
    provider: "resend",
  });
  const start = new Date();
  let releaseSlowWorker: () => void = () => undefined;
  const slowWorkerHolds = new Promise<void>((resolve) => {
    releaseSlowWorker = resolve;
  });

  const slow = processNextOutboxJob({
    deliver: async () => {
      await slowWorkerHolds;
      return { externalMessageId: "msg_slow" };
    },
    kinds: [LEASE_KIND],
    now: start,
  });
  // Let the slow worker commit its claim before the second one looks.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if ((await outboxRow(deduplicationKey))?.status === "sending") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const fresh = await processNextOutboxJob({
    deliver: async () => ({ externalMessageId: "msg_fresh" }),
    kinds: [LEASE_KIND],
    now: new Date(start.getTime() + 3 * MINUTE),
  });
  assert.equal(fresh.status, "sent");

  releaseSlowWorker();
  await assert.rejects(slow, /lease_lost/u);

  const [row] = await client<
    { attempt_count: number; external_message_id: string | null; status: string }[]
  >`
    SELECT status, attempt_count, external_message_id FROM purchase_side_effects
    WHERE deduplication_key = ${deduplicationKey}`;
  assert.deepEqual(row, {
    attempt_count: 2,
    external_message_id: "msg_fresh",
    status: "sent",
  });
});

test("a Stripe event left by a dead worker is taken again only after its lease ends", async () => {
  const eventId = `evt_lease_expiry_${run}`;
  await recordVerifiedStripeEvent({
    apiVersion: "2026-11-18.endive",
    eventType: INBOX_TYPE,
    livemode: false,
    payload: { id: eventId, object: "event" },
    receivedAt: new Date(),
    stripeCreatedAt: new Date(),
    stripeEventId: eventId,
  });
  const start = new Date();

  const abandoned = await claimNextStripeInboxEvent({
    eventTypes: [INBOX_TYPE],
    now: start,
  });
  assert.ok(abandoned);

  const duringLease = await claimNextStripeInboxEvent({
    eventTypes: [INBOX_TYPE],
    now: new Date(start.getTime() + MINUTE),
  });
  assert.equal(duringLease, null);

  const afterLease = await claimNextStripeInboxEvent({
    eventTypes: [INBOX_TYPE],
    now: new Date(start.getTime() + 3 * MINUTE),
  });
  assert.ok(afterLease);
  assert.equal(afterLease.stripeEventId, eventId);
  assert.notEqual(afterLease.leaseToken, abandoned.leaseToken);
  assert.equal(afterLease.attemptCount, 2);
});
