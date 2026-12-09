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

const client = postgres(databaseUrl, { max: 2, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

type InvoiceRow = {
  amount_minor: number;
  buyer_email_snapshot: string | null;
  buyer_name_snapshot: string | null;
  invoice_number: string;
  sequence_number: number;
};

test("a later projection of the same payment never rewrites its issued invoice", async () => {
  const suffix = randomUUID();
  const paymentIntentId = `pi_invoice_immutable_${suffix}`;
  const issued: PaymentRecordSnapshot = {
    ...createEmptyPaymentRecord(),
    amount: "5000",
    currency: "pln",
    customer_email: "buyer@example.test",
    customer_full_name: "Buyer On The Invoice",
    first_seen_at: "2095-03-02T08:00:00.000Z",
    invoice_issued_at: "2095-03-02T08:00:00.000Z",
    invoice_number: "FV/2095/03/701",
    outcome: "succeeded",
    payment_intent_id: paymentIntentId,
    status: "succeeded",
    updated_at: "2095-03-02T08:01:00.000Z",
  };
  const readInvoice = async () => {
    const [row] = await client<InvoiceRow[]>`
      SELECT i.amount_minor, i.buyer_email_snapshot, i.buyer_name_snapshot,
        i.invoice_number, i.sequence_number
      FROM invoices i JOIN purchases p ON p.id = i.purchase_id
      WHERE p.payment_intent_id = ${paymentIntentId}
    `;
    return row;
  };

  try {
    await projectPayment(issued);
    const before = await readInvoice();
    assert.equal(before?.buyer_name_snapshot, "Buyer On The Invoice");

    await projectPayment({
      ...issued,
      amount: "6000",
      customer_email: "changed@example.test",
      customer_full_name: "Someone Else",
      updated_at: "2095-03-03T08:00:00.000Z",
    });

    assert.deepEqual(await readInvoice(), before);
  } finally {
    await client`
      DELETE FROM invoices
      WHERE purchase_id IN (SELECT id FROM purchases WHERE payment_intent_id = ${paymentIntentId})
    `;
    await client`DELETE FROM purchases WHERE payment_intent_id = ${paymentIntentId}`;
    await client`DELETE FROM invoice_sequences WHERE sequence_year = 2095 AND sequence_month = 3`;
  }
});
