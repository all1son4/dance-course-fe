import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The admin's copy of a buyer's invoice against a real database: the same PDF as the
 * email's attachment (same file name, same bytes on every build), and a clear refusal
 * where there is no invoice to give. Invented purchases only.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().replaceAll("-", "").slice(0, 10);

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

const buy = async (label: string, name: string) => {
  const paymentIntentId = `pi_ic_${run}_${label}`;
  await client`
    INSERT INTO purchases (payment_intent_id, amount_minor, currency, stripe_status, outcome,
      succeeded_at, first_seen_at, offer_external_id, product_external_id,
      customer_full_name_snapshot, customer_email_snapshot, customer_country_snapshot)
    VALUES (${paymentIntentId}, 59000, 'pln', 'succeeded', 'succeeded',
      '2026-10-01T09:00:00Z', '2026-10-01T09:00:00Z', 'off_5DxR2mL8qJ4v', 'prd_2QfH8nW5cK3y',
      ${name}, ${`${label}.${run}@example.test`}, 'PL')`;
  return paymentIntentId;
};

test("the admin's copy is the buyer's invoice: its file name and the same bytes each time", async () => {
  const { allocateInvoiceForPaymentIntent } = await import("@/db/invoice-repository");
  const { readInvoiceCopy } = await import("@/lib/invoices/admin-invoice-copy");
  const paymentIntentId = await buy("paid", "Maria Kowalska");
  const record = await allocateInvoiceForPaymentIntent({
    issuedAt: new Date("2026-10-01T09:00:05Z"),
    paymentIntentId,
  });

  const first = await readInvoiceCopy(paymentIntentId);
  const second = await readInvoiceCopy(paymentIntentId);
  assert.equal(first.ok && second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(first.content.subarray(0, 5).toString(), "%PDF-");
  assert.equal(
    first.filename,
    `${record.invoice_number.replace(/[^A-Za-z0-9_-]+/gu, "-")}.pdf`,
  );
  assert.ok(first.content.equals(second.content));
});

test("no invoice, an erased buyer or no purchase: a refusal, not a document", async () => {
  const { allocateInvoiceForPaymentIntent } = await import("@/db/invoice-repository");
  const { readInvoiceCopy } = await import("@/lib/invoices/admin-invoice-copy");
  const { ERASED_PERSON_NAME } = await import("@/lib/admin/person-key");

  assert.deepEqual(await readInvoiceCopy(await buy("bare", "No Invoice")), {
    error: "invoice_missing",
    ok: false,
  });

  const erased = await buy("erased", ERASED_PERSON_NAME);
  await allocateInvoiceForPaymentIntent({
    issuedAt: new Date("2026-10-01T09:00:05Z"),
    paymentIntentId: erased,
  });
  assert.deepEqual(await readInvoiceCopy(erased), {
    error: "invoice_buyer_erased",
    ok: false,
  });

  assert.deepEqual(await readInvoiceCopy(`pi_ic_${run}_missing`), {
    error: "purchase_not_found",
    ok: false,
  });
});
