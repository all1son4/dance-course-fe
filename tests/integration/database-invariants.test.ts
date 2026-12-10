import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const client = postgres(getRequiredTestDatabaseUrl(), {
  max: 4,
  prepare: false,
});

after(async () => {
  await client.end();
});

const assertConstraintViolation = async (
  operation: Promise<unknown>,
  constraintName: string,
) => {
  await assert.rejects(operation, (error: unknown) => {
    if (!error || typeof error !== "object") {
      return false;
    }

    return (
      "code" in error &&
      error.code === "23514" &&
      "constraint_name" in error &&
      error.constraint_name === constraintName
    );
  });
};

test("rolls back a failed event transaction", async () => {
  const eventId = `evt_test_safe02_rollback_${randomUUID()}`;

  await assert.rejects(
    client.begin(async (transaction) => {
      await transaction`
        INSERT INTO stripe_events (
          stripe_event_id,
          event_type,
          processing_status,
          payload
        ) VALUES (
          ${eventId},
          'payment_intent.succeeded',
          'pending',
          '{}'::jsonb
        )
      `;

      throw new Error("force_test_rollback");
    }),
    /force_test_rollback/u,
  );

  const [row] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM stripe_events
    WHERE stripe_event_id = ${eventId}
  `;

  assert.equal(row?.count, 0);
});

test("an invoiced purchase cannot be deleted while its invoice exists", async () => {
  const paymentIntentId = `pi_invoice_restrict_${randomUUID()}`;
  const [purchase] = await client<{ id: string }[]>`
    INSERT INTO purchases (payment_intent_id, amount_minor, currency, stripe_status, outcome)
    VALUES (${paymentIntentId}, 5000, 'eur', 'succeeded', 'succeeded')
    RETURNING id
  `;

  try {
    await client`
      INSERT INTO invoices (purchase_id, invoice_number, issued_at, sequence_year,
        sequence_month, sequence_number, amount_minor, currency)
      VALUES (${purchase!.id}, 'FV/2096/04/901', '2096-04-01T10:00:00Z', 2096, 4, 901,
        5000, 'eur')
    `;

    // A deleted purchase would take the number with it and leave a hole (М14).
    await assert.rejects(
      client`DELETE FROM purchases WHERE id = ${purchase!.id}`,
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23503" &&
        "constraint_name" in error &&
        error.constraint_name === "invoices_purchase_id_purchases_id_fk",
    );
  } finally {
    await client`DELETE FROM invoices WHERE purchase_id = ${purchase!.id}`;
    await client`DELETE FROM purchases WHERE id = ${purchase!.id}`;
    await client`
      DELETE FROM invoice_sequences WHERE sequence_year = 2096 AND sequence_month = 4
    `;
  }
});

test("keeps invoice counters aligned for imported invoice numbers", async () => {
  const suffix = randomUUID();
  const paymentIntentIds = [
    `pi_invoice_sequence_import_first_${suffix}`,
    `pi_invoice_sequence_import_second_${suffix}`,
  ];
  const sequenceYear = 2097;
  const sequenceMonth = 5;

  try {
    const purchases = await client<{ id: string }[]>`
      INSERT INTO purchases (
        payment_intent_id,
        amount_minor,
        currency,
        stripe_status,
        outcome
      )
      SELECT
        payment_intent_id,
        5000,
        'eur',
        'succeeded',
        'succeeded'
      FROM unnest(${paymentIntentIds}::text[]) AS input(payment_intent_id)
      RETURNING id
    `;
    const [firstPurchase, secondPurchase] = purchases;
    assert.ok(firstPurchase && secondPurchase);

    await client`
      INSERT INTO invoices (
        purchase_id,
        invoice_number,
        issued_at,
        sequence_year,
        sequence_month,
        sequence_number,
        amount_minor,
        currency
      ) VALUES (
        ${firstPurchase.id},
        'FV/2097/05/901',
        '2097-05-01T10:00:00Z',
        ${sequenceYear},
        ${sequenceMonth},
        901,
        5000,
        'eur'
      ), (
        ${secondPurchase.id},
        'FV/2097/05/900',
        '2097-05-01T10:01:00Z',
        ${sequenceYear},
        ${sequenceMonth},
        900,
        5000,
        'eur'
      )
    `;

    const [afterInsert] = await client<{ lastSequence: number }[]>`
      SELECT last_sequence AS "lastSequence"
      FROM invoice_sequences
      WHERE sequence_year = ${sequenceYear}
        AND sequence_month = ${sequenceMonth}
    `;

    assert.equal(afterInsert?.lastSequence, 901);

    await client`
      UPDATE invoices
      SET
        invoice_number = 'FV/2097/05/902',
        sequence_number = 902
      WHERE purchase_id = ${secondPurchase.id}
    `;

    const [afterUpdate] = await client<{ lastSequence: number }[]>`
      SELECT last_sequence AS "lastSequence"
      FROM invoice_sequences
      WHERE sequence_year = ${sequenceYear}
        AND sequence_month = ${sequenceMonth}
    `;

    assert.equal(afterUpdate?.lastSequence, 902);
  } finally {
    // An invoice keeps its purchase (RESTRICT): it goes first.
    await client`
      DELETE FROM invoices
      WHERE purchase_id IN (SELECT id FROM purchases WHERE payment_intent_id IN ${client(paymentIntentIds)})
    `;
    await client`
      DELETE FROM purchases
      WHERE payment_intent_id IN ${client(paymentIntentIds)}
    `;
    await client`
      DELETE FROM invoice_sequences
      WHERE sequence_year = ${sequenceYear}
        AND sequence_month = ${sequenceMonth}
    `;
  }
});

test("stores one provider event under concurrent duplicate inserts", async () => {
  const eventId = `evt_test_safe02_unique_${randomUUID()}`;
  const insertEvent = () => client`
    INSERT INTO stripe_events (
      stripe_event_id,
      event_type,
      processing_status,
      payload
    ) VALUES (
      ${eventId},
      'payment_intent.succeeded',
      'pending',
      '{}'::jsonb
    )
  `;

  try {
    const results = await Promise.allSettled([insertEvent(), insertEvent()]);
    const fulfilledCount = results.filter(
      (result) => result.status === "fulfilled",
    ).length;
    const rejectedResults = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );

    assert.equal(fulfilledCount, 1);
    assert.equal(rejectedResults.length, 1);
    assert.equal(rejectedResults[0]?.reason?.code, "23505");

    const [row] = await client<{ count: number }[]>`
      SELECT count(*)::int AS count
      FROM stripe_events
      WHERE stripe_event_id = ${eventId}
    `;

    assert.equal(row?.count, 1);
  } finally {
    await client`
      DELETE FROM stripe_events
      WHERE stripe_event_id = ${eventId}
    `;
  }
});

test("rejects invalid catalog, purchase, and report values", async () => {
  const suffix = randomUUID();

  await assertConstraintViolation(
    client`
      INSERT INTO products (
        code,
        external_product_id,
        slug,
        type,
        title,
        description,
        description_keys
      ) VALUES (
        ${`invalid-${suffix}`},
        ${`invalid-${suffix}`},
        ${`invalid-${suffix}`},
        'video',
        'Invalid product',
        '[]'::jsonb,
        '[]'::jsonb
      )
    `,
    "products_type_check",
  );

  await assertConstraintViolation(
    client`
      INSERT INTO purchases (
        payment_intent_id,
        amount_minor,
        currency,
        stripe_status,
        outcome
      ) VALUES (
        ${`pi_invalid_amount_${suffix}`},
        -1,
        'pln',
        'requires_payment_method',
        'failed'
      )
    `,
    "purchases_amount_minor_check",
  );

  await assertConstraintViolation(
    client`
      INSERT INTO monthly_report_runs (
        report_key,
        report_family,
        period_start_utc,
        period_end_utc,
        generated_at_utc,
        delivery_status,
        row_count
      ) VALUES (
        ${`invalid-report-${suffix}`},
        'monthly-sales',
        '2026-08-02T00:00:00Z',
        '2026-08-01T00:00:00Z',
        '2026-08-03T00:00:00Z',
        'sent',
        0
      )
    `,
    "monthly_report_runs_status_range_check",
  );
});

test("keeps offer ownership coherent across products", async () => {
  const suffix = randomUUID();
  const [firstProduct] = await client<{ id: string }[]>`
    INSERT INTO products (
      code,
      external_product_id,
      slug,
      type,
      title,
      description,
      description_keys
    ) VALUES (
      ${`first-${suffix}`},
      ${`first-${suffix}`},
      ${`first-${suffix}`},
      'course',
      'First product',
      '[]'::jsonb,
      '[]'::jsonb
    )
    RETURNING id
  `;
  assert.ok(firstProduct);
  const [secondProduct] = await client<{ id: string }[]>`
    INSERT INTO products (
      code,
      external_product_id,
      slug,
      type,
      title,
      description,
      description_keys
    ) VALUES (
      ${`second-${suffix}`},
      ${`second-${suffix}`},
      ${`second-${suffix}`},
      'course',
      'Second product',
      '[]'::jsonb,
      '[]'::jsonb
    )
    RETURNING id
  `;
  assert.ok(secondProduct);

  try {
    const [offer] = await client<{ id: string }[]>`
      INSERT INTO product_offers (
        external_offer_id,
        product_id,
        code,
        label
      ) VALUES (
        ${`offer-${suffix}`},
        ${firstProduct.id},
        'standard',
        'Standard'
      )
      RETURNING id
    `;
    assert.ok(offer);

    await assert.rejects(
      client`
        INSERT INTO purchases (
          payment_intent_id,
          product_id,
          offer_id,
          amount_minor,
          currency,
          stripe_status,
          outcome
        ) VALUES (
          ${`pi_mismatched_offer_${suffix}`},
          ${secondProduct.id},
          ${offer.id},
          100,
          'pln',
          'requires_payment_method',
          'failed'
        )
      `,
      (error: unknown) =>
        Boolean(
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "23503" &&
          "constraint_name" in error &&
          error.constraint_name === "purchases_offer_product_fk",
        ),
    );
  } finally {
    await client`
      DELETE FROM products
      WHERE id IN (${firstProduct.id}, ${secondProduct.id})
    `;
  }
});

test("contracted schema rejects retired exports and has no checkpoint table", async () => {
  const [state] = await client<{ checkpointAbsent: boolean; pdfKeyAbsent: boolean }[]>`
    SELECT
      to_regclass('public.data_backfill_runs') IS NULL AS "checkpointAbsent",
      NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'invoices'
          AND column_name = 'pdf_storage_key'
      ) AS "pdfKeyAbsent"
  `;
  assert.deepEqual(state, { checkpointAbsent: true, pdfKeyAbsent: true });

  await assertConstraintViolation(
    client`
      INSERT INTO purchase_side_effects (deduplication_key, kind, provider, status)
      VALUES (${`retired-export:${randomUUID()}`}, 'successful_customer_export',
        'google_sheets', 'sent')
    `,
    "purchase_side_effects_retired_values_check",
  );
});
