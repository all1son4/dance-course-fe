import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { findPaymentAccessRecord } from "@/db/payment-records";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, {
  max: 4,
  prepare: false,
});
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

const insertPurchase = async ({
  amountMinor,
  checkoutSessionId,
  outcome,
  paymentIntentId,
  timestamp,
}: {
  amountMinor: number;
  checkoutSessionId: string;
  outcome: "failed" | "processing" | "succeeded";
  paymentIntentId: string;
  timestamp: Date;
}) => {
  await client`
    INSERT INTO purchases (
      payment_intent_id,
      checkout_session_id,
      customer_email_snapshot,
      amount_minor,
      currency,
      stripe_status,
      outcome,
      first_seen_at,
      created_at,
      updated_at
    ) VALUES (
      ${paymentIntentId},
      ${checkoutSessionId},
      ${`${paymentIntentId}@example.com`},
      ${amountMinor},
      'pln',
      ${outcome === "failed" ? "requires_payment_method" : outcome},
      ${outcome},
      ${timestamp},
      ${timestamp},
      ${timestamp}
    )
  `;
};

test("a payment intent's own record wins; a checkout falls back to its latest succeeded record", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const checkoutSessionId = `cs_access_${suffix}`;
  const pendingCheckoutSessionId = `cs_access_pending_${suffix}`;
  const paymentIntentIds = Array.from(
    { length: 12 },
    (_, index) => `pi_access_${suffix}_${index}`,
  );
  const latestPaymentIntentId = paymentIntentIds[paymentIntentIds.length - 1]!;
  const failedPaymentIntentId = `pi_access_failed_${suffix}`;
  const processingPaymentIntentId = `pi_access_processing_${suffix}`;

  try {
    for (const [index, paymentIntentId] of paymentIntentIds.entries()) {
      await insertPurchase({
        amountMinor: 1_000 + index,
        checkoutSessionId,
        outcome: "succeeded",
        paymentIntentId,
        timestamp: new Date(Date.UTC(2026, 7, 13, 8, index)),
      });
    }
    await insertPurchase({
      amountMinor: 900,
      checkoutSessionId: pendingCheckoutSessionId,
      outcome: "failed",
      paymentIntentId: failedPaymentIntentId,
      timestamp: new Date(Date.UTC(2026, 7, 13, 9, 0)),
    });
    await insertPurchase({
      amountMinor: 900,
      checkoutSessionId: pendingCheckoutSessionId,
      outcome: "processing",
      paymentIntentId: processingPaymentIntentId,
      timestamp: new Date(Date.UTC(2026, 7, 13, 9, 5)),
    });

    const latestCheckoutRecord = await findPaymentAccessRecord({
      checkoutSessionId,
      paymentIntentId: `pi_access_missing_${suffix}`,
    });
    const directIntentRecord = await findPaymentAccessRecord({
      checkoutSessionId,
      paymentIntentId: paymentIntentIds[0]!,
    });
    const failedIntentRecord = await findPaymentAccessRecord({
      checkoutSessionId: pendingCheckoutSessionId,
      paymentIntentId: failedPaymentIntentId,
    });
    const processingCheckoutRecord = await findPaymentAccessRecord({
      checkoutSessionId: pendingCheckoutSessionId,
      paymentIntentId: `pi_access_missing_${suffix}`,
    });
    const missingRecord = await findPaymentAccessRecord({
      checkoutSessionId: `cs_access_missing_${suffix}`,
      paymentIntentId: `pi_access_missing_${suffix}`,
    });

    assert.equal(latestCheckoutRecord?.payment_intent_id, latestPaymentIntentId);
    assert.equal(latestCheckoutRecord?.amount, "1011");
    assert.equal(directIntentRecord?.payment_intent_id, paymentIntentIds[0]);
    assert.equal(failedIntentRecord?.payment_intent_id, failedPaymentIntentId);
    assert.equal(failedIntentRecord?.outcome, "failed");
    assert.equal(processingCheckoutRecord, null);
    assert.equal(missingRecord, null);
  } finally {
    await client`
      DELETE FROM purchases
      WHERE checkout_session_id IN (${checkoutSessionId}, ${pendingCheckoutSessionId})
    `;
  }
});
