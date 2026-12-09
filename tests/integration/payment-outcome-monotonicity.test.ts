import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import {
  createEmptyPaymentRecord,
  type PaymentRecordSnapshot,
} from "@/lib/payment-record";

import { projectPayment } from "../helpers/project-payment";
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

const createPaymentRecord = ({
  eventId,
  outcome,
  paymentIntentId,
  status,
  timestamp,
}: {
  eventId: string;
  outcome: PaymentRecordSnapshot["outcome"];
  paymentIntentId: string;
  status: string;
  timestamp: string;
}): PaymentRecordSnapshot => ({
  ...createEmptyPaymentRecord(),
  amount: "5000",
  checkout_currency: "eur",
  currency: "eur",
  first_seen_at: "2026-08-08T08:00:00.000Z",
  latest_event_id: eventId,
  latest_event_type: `payment_intent.${status}`,
  outcome,
  payment_intent_id: paymentIntentId,
  status,
  updated_at: timestamp,
});

const readPaymentState = async (paymentIntentId: string) => {
  const [row] = await client<
    {
      latestEventId: string | null;
      outcome: string;
      stripeStatus: string;
    }[]
  >`
    SELECT
      latest_event_id AS "latestEventId",
      outcome,
      stripe_status AS "stripeStatus"
    FROM purchases
    WHERE payment_intent_id = ${paymentIntentId}
  `;

  return row;
};

const deletePayment = (paymentIntentId: string) => client`
  DELETE FROM purchases
  WHERE payment_intent_id = ${paymentIntentId}
`;

test("keeps success under concurrent success and failure projections", async () => {
  const paymentIntentId = `pi_safe04_concurrent_${randomUUID().replaceAll("-", "")}`;

  try {
    await projectPayment(
      createPaymentRecord({
        eventId: "evt_safe04_initial_processing",
        outcome: "processing",
        paymentIntentId,
        status: "processing",
        timestamp: "2026-08-08T09:00:00.000Z",
      }),
    );

    await Promise.all([
      projectPayment(
        createPaymentRecord({
          eventId: "evt_safe04_concurrent_succeeded",
          outcome: "succeeded",
          paymentIntentId,
          status: "succeeded",
          timestamp: "2026-08-08T09:01:00.000Z",
        }),
      ),
      projectPayment(
        createPaymentRecord({
          eventId: "evt_safe04_concurrent_failed",
          outcome: "failed",
          paymentIntentId,
          status: "requires_payment_method",
          timestamp: "2026-08-08T09:02:00.000Z",
        }),
      ),
    ]);

    const storedState = await readPaymentState(paymentIntentId);

    assert.deepEqual(storedState, {
      latestEventId: "evt_safe04_concurrent_succeeded",
      outcome: "succeeded",
      stripeStatus: "succeeded",
    });
  } finally {
    await deletePayment(paymentIntentId);
  }
});
