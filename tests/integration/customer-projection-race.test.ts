import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { createEmptyPaymentRecord } from "@/lib/payment-record";

import { projectPayment } from "../helpers/project-payment";
import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 3, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

test("two events of one new buyer at the same moment leave one customer", async () => {
  const run = randomUUID().slice(0, 8);
  const email = `race-${run}@example.test`;
  const paymentIntentIds = [`pi_customer_race_${run}_a`, `pi_customer_race_${run}_b`];
  const record = (paymentIntentId: string) => ({
    ...createEmptyPaymentRecord(),
    amount: "5000",
    currency: "pln",
    customer_email: email,
    first_seen_at: "2026-12-09T10:00:00.000Z",
    outcome: "succeeded",
    payment_intent_id: paymentIntentId,
    status: "succeeded",
    updated_at: "2026-12-09T10:00:00.000Z",
  });
  const countCustomers = async () => {
    const [row] = await client<{ count: number }[]>`
      SELECT count(*)::int AS count FROM customers WHERE normalized_email = ${email}`;
    return row?.count ?? 0;
  };

  try {
    // Both projections reach the buyer's lock while it is held here, as two
    // instances would; none may insert until it is released.
    let projections: Promise<unknown> | undefined;
    await client.begin(async (sql) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`customer:${email}`}, 0))`;
      projections = Promise.all(paymentIntentIds.map((id) => projectPayment(record(id))));
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(await countCustomers(), 0);
    });
    await projections;

    assert.equal(await countCustomers(), 1);
    const owners = await client<{ customer_id: string | null }[]>`
      SELECT DISTINCT customer_id FROM purchases WHERE payment_intent_id IN ${client(paymentIntentIds)}`;
    assert.equal(owners.length, 1);
  } finally {
    await client`DELETE FROM purchases WHERE payment_intent_id IN ${client(paymentIntentIds)}`;
    await client`DELETE FROM customers WHERE normalized_email = ${email}`;
  }
});
