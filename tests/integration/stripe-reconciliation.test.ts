import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { findPaymentIntentIdsKnownToSite } from "@/db/stripe-reconciliation";
import { createEmptyPaymentRecord } from "@/lib/payment-record";

import { projectPayment } from "../helpers/project-payment";
import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

test("a payment is known by its purchase, its processed event or a skipped event's payload", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const purchased = `pi_recon_purchase_${suffix}`;
  const processed = `pi_recon_processed_${suffix}`;
  const skipped = `pi_recon_skipped_${suffix}`;
  const unknown = `pi_recon_unknown_${suffix}`;
  const eventIds = [`evt_recon_processed_${suffix}`, `evt_recon_skipped_${suffix}`];

  try {
    await projectPayment({
      ...createEmptyPaymentRecord(),
      amount: "5000",
      currency: "pln",
      first_seen_at: "2026-12-09T08:00:00.000Z",
      outcome: "succeeded",
      payment_intent_id: purchased,
      status: "succeeded",
      updated_at: "2026-12-09T08:01:00.000Z",
    });
    await client`
      INSERT INTO stripe_events (
        stripe_event_id, event_type, payload, payment_intent_id,
        processing_status, processed_at
      )
      VALUES (
        ${eventIds[0]!},
        'payment_intent.succeeded',
        ${client.json({ data: { object: { id: processed } } })},
        ${processed},
        'processed',
        now()
      )
    `;
    // Skipped events keep no payment intent id of their own.
    await client`
      INSERT INTO stripe_events (
        stripe_event_id, event_type, payload, processing_status, processed_at
      )
      VALUES (
        ${eventIds[1]!},
        'payment_intent.succeeded',
        ${client.json({ data: { object: { id: skipped } } })},
        'skipped',
        now()
      )
    `;

    const known = await findPaymentIntentIdsKnownToSite([
      purchased,
      processed,
      skipped,
      unknown,
    ]);

    assert.deepEqual([...known].sort(), [processed, purchased, skipped].sort());
    assert.deepEqual(await findPaymentIntentIdsKnownToSite([]), new Set());
  } finally {
    await client`DELETE FROM stripe_events WHERE stripe_event_id IN ${client(eventIds)}`;
    await client`DELETE FROM purchases WHERE payment_intent_id = ${purchased}`;
  }
});
