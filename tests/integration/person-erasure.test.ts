import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { readPersonCard, searchPeople } from "@/db/person-data";
import { erasePerson } from "@/db/person-erasure";
import * as schema from "@/db/schema";
import { ERASED_PERSON_NAME } from "@/lib/admin/person-key";
import { generateMonthlySalesReportCsvForMonth } from "@/lib/monthly-sales-report";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

const CHOREO = { offer: "off_5DxR2mL8qJ4v", product: "prd_2QfH8nW5cK3y" };
const BIRTHDAY = {
  offer: "off_choreo_birthday_drop_standard",
  product: "prd_choreo_birthday_drop",
};
// A month of its own, so no other test's sale can break the report's checks.
const BOUGHT = "2025-03-10T10:00:00Z";
const ENDED = "2025-06-10T10:00:00Z";

const createPerson = async (
  name: string,
  values: {
    accessEnd?: string | null;
    boughtAt?: string;
    product?: typeof CHOREO;
    telegramId?: string;
  } = {},
) => {
  const run = randomUUID().replaceAll("-", "").slice(0, 12);
  const product = values.product ?? CHOREO;
  const boughtAt = values.boughtAt ?? BOUGHT;
  const accessEnd = values.accessEnd === undefined ? ENDED : values.accessEnd;
  const person = {
    address: `Secret Street ${run}`,
    chat: `erase_chat_${run}`,
    email: `${name}.${run}@example.test`,
    fullName: `Erase ${name} ${run}`,
    instagram: `${name}.ig.${run}`,
    intent: `pi_erase_${run}`,
    run,
    session: `cs_erase_${run}`,
    telegram: `${name}_tg_${run}`,
    telegramId: values.telegramId ?? `tgid${run}`,
  };
  const [customer] = await client<{ id: string }[]>`
    INSERT INTO customers ${client({
      address_line: person.address,
      email: person.email,
      full_name: person.fullName,
      instagram_username: person.instagram,
      normalized_email: person.email,
      telegram_username: `@${person.telegram}`,
    })} RETURNING id`;
  const [purchase] = await client<{ id: string }[]>`
    INSERT INTO purchases ${client({
      amount_minor: 20000,
      checkout_session_id: person.session,
      currency: "pln",
      customer_address_line_snapshot: person.address,
      customer_country_snapshot: "PL",
      customer_email_snapshot: person.email,
      customer_full_name_snapshot: person.fullName,
      customer_id: customer!.id,
      customer_instagram_username_snapshot: person.instagram,
      first_seen_at: boughtAt,
      offer_external_id: product.offer,
      outcome: "succeeded",
      payment_intent_id: person.intent,
      product_external_id: product.product,
      settlement_amount_minor: 20000,
      settlement_currency: "pln",
      source: "stripe",
      stripe_balance_transaction_id: `txn_${run}`,
      stripe_fee_amount_minor: 500,
      stripe_net_amount_minor: 19500,
      stripe_status: "succeeded",
      succeeded_at: boughtAt,
      telegram_user_id: person.telegramId,
    })} RETURNING id`;
  const [entitlement] = await client<{ id: string }[]>`
    INSERT INTO access_entitlements ${client({
      customer_id: customer!.id,
      expires_at: accessEnd,
      purchase_id: purchase!.id,
      status: "activated",
      telegram_chat_id: person.chat,
      telegram_user_id: person.telegramId,
      telegram_username: person.telegram,
    })} RETURNING id`;
  await client`
    INSERT INTO telegram_user_bindings ${client({
      bound_at: boughtAt,
      chat_id: person.chat,
      customer_email_snapshot: person.email,
      entitlement_id: entitlement!.id,
      last_seen_at: boughtAt,
      purchase_id: purchase!.id,
      status: "revoked",
      telegram_user_id: person.telegramId,
      telegram_username: person.telegram,
    })}`;
  await client`
    INSERT INTO telegram_access_tokens ${client({
      customer_email_snapshot: person.email,
      entitlement_id: entitlement!.id,
      expires_at: boughtAt,
      link_kind: "channel_invite",
      purchase_id: purchase!.id,
      status: "used",
      telegram_user_id: person.telegramId,
      telegram_username: person.telegram,
      token_hash: `hash_${run}`,
      token_id: `token_${run}`,
    })}`;
  await client`
    INSERT INTO invoices ${client({
      amount_minor: 20000,
      buyer_address_snapshot: person.address,
      buyer_email_snapshot: person.email,
      buyer_name_snapshot: person.fullName,
      currency: "pln",
      invoice_number: `ERASE-${run}`,
      issued_at: boughtAt,
      purchase_id: purchase!.id,
      sequence_month: 3,
      sequence_number: 1 + Number.parseInt(run.slice(0, 7), 16),
      sequence_year: 2025,
    })}`;
  const eventId = `evt_erase_${run}`;
  await client`
    INSERT INTO stripe_events ${client({
      event_type: "payment_intent.succeeded",
      outcome_snapshot: "succeeded",
      payload: client.json({
        data: {
          object: {
            id: person.intent,
            metadata: { customer_nickname: person.telegram },
            receipt_email: person.email,
          },
        },
        id: eventId,
        type: "payment_intent.succeeded",
      }),
      payment_intent_id: person.intent,
      processed_at: boughtAt,
      processing_status: "processed",
      purchase_id: purchase!.id,
      stripe_created_at: boughtAt,
      stripe_event_id: eventId,
    })}`;
  const job = (
    kind: string,
    status: string,
    extra: { purchase_id?: null; sent_at?: string } = {},
  ) =>
    client`
      INSERT INTO purchase_side_effects ${client({
        deduplication_key: `erase:${kind}:${run}`,
        kind,
        payload: client.json({ _outboxVersion: 1, email: { to: person.email } }),
        purchase_id: purchase!.id,
        recipient: person.email,
        status,
        ...extra,
      })}`;
  await job("purchase_success_email", "sent", { sent_at: boughtAt });
  await job("choreo_access_expiry_reminder", "pending");
  await job("campaign_email_delivery", "sent", { purchase_id: null, sent_at: boughtAt });
  await client`
    INSERT INTO hub_discount_verifications ${client({
      checkout_session_id: person.session,
      expires_at: ENDED,
      status: "not_member",
      telegram_user_id: person.telegramId,
      telegram_username: person.telegram,
    })}`;
  const lead = (campaign: string, status: string) => client`
    INSERT INTO email_campaign_leads ${client({
      campaign_key: campaign,
      email: person.email,
      email_send_status: status,
      full_name: person.fullName,
      lead_id: `lead_${campaign}_${run}`,
      normalized_email: person.email,
      social_contact: person.instagram,
    })}`;
  await lead("erase_test", "sent");
  await lead("unsubscribed", "blocked");
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en) VALUES (${`erase-${run}`}, 'Erase form')
    RETURNING id`;
  const [round] = await client<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label) VALUES (${form!.id}, '1') RETURNING id`;
  await client`
    INSERT INTO signup_answers ${client({
      email: person.email,
      form_id: form!.id,
      full_name: person.fullName,
      instagram_username: person.instagram,
      locale: "ru",
      normalized_email: person.email,
      privacy_policy_version: "privacy-policy-v3",
      round_id: round!.id,
      source: "site",
      submission_key: randomUUID(),
      telegram_username: person.telegram,
    })}`;

  return {
    ...person,
    cleanUp: async () => {
      await client`DELETE FROM signup_forms WHERE id = ${form!.id}`;
      await client`DELETE FROM email_campaign_leads WHERE normalized_email = ${person.email}`;
      await client`DELETE FROM hub_discount_verifications WHERE checkout_session_id = ${person.session}`;
      await client`DELETE FROM purchase_side_effects WHERE deduplication_key LIKE ${`erase:%:${run}`}`;
      await client`DELETE FROM stripe_events WHERE stripe_event_id = ${eventId}`;
      await client`DELETE FROM invoices WHERE purchase_id = ${purchase!.id}`;
      await client`DELETE FROM purchases WHERE id = ${purchase!.id}`;
      await client`DELETE FROM customers WHERE id = ${customer!.id}`;
    },
    customerId: customer!.id,
    key: { email: person.email, kind: "email" } as const,
    purchaseId: purchase!.id,
  };
};

type Person = Awaited<ReturnType<typeof createPerson>>;

const TABLES = Object.values(schema).flatMap((table) =>
  is(table, PgTable) ? [getTableName(table)] : [],
);

/** Every table whose rows still mention one of the values, whatever the column. */
const tablesMentioning = async (values: string[]) => {
  const found: string[] = [];
  for (const name of TABLES) {
    const [row] = await client<{ hits: number }[]>`
      SELECT count(*)::int AS hits FROM ${client(name)} t
      WHERE EXISTS (
        SELECT 1 FROM unnest(${values}::text[]) v WHERE strpos(lower(t::text), lower(v)) > 0
      )`;
    if (row!.hits > 0) found.push(name);
  }
  return found.sort();
};
const traces = (person: Person) => [
  person.email,
  person.fullName,
  person.instagram,
  person.telegram,
  person.telegramId,
  person.address,
];

test("erasing a person leaves the invoice and the unsubscribe, and nothing else of them", async () => {
  const person = await createPerson("gone");
  const friend = await createPerson("friend", { telegramId: person.telegramId });

  try {
    for (const query of [
      person.email,
      `@${person.instagram}`,
      person.telegram,
      person.telegramId,
      `gone ${person.run}`,
    ]) {
      const keys = (await searchPeople(query)).map((found) => found.key);
      // A client is found by the record, whichever of their values is searched.
      assert.ok(keys.includes(`customer:${person.customerId}`), query);
    }
    // Every kind of record starts out with the person's data in it.
    assert.deepEqual(await tablesMentioning(traces(person)), [
      "access_entitlements",
      "customers",
      "email_campaign_leads",
      "hub_discount_verifications",
      "invoices",
      "purchase_side_effects",
      "purchases",
      "signup_answers",
      "stripe_events",
      "telegram_access_tokens",
      "telegram_user_bindings",
    ]);

    const card = await readPersonCard(person.key, `email:${person.email}`);
    assert.equal(card?.purchases.length, 1);
    assert.equal(card?.answers.length, 1);
    assert.equal(card?.unsubscribed, true);
    assert.deepEqual(
      card?.accesses.filter((access) => access.blocks),
      [],
    );
    // The same Telegram account on another email is shown, not merged.
    assert.deepEqual(card?.sameTelegram, [
      { key: `email:${friend.email}`, label: friend.email },
    ]);

    const reportBefore = await generateMonthlySalesReportCsvForMonth({
      reportMonth: "2025-03",
    });

    assert.equal(await erasePerson(person.key), "erased");

    // The account itself is the friend's too, so it is looked for separately below.
    assert.deepEqual(
      await tablesMentioning(
        traces(person).filter((value) => value !== person.telegramId),
      ),
      ["email_campaign_leads", "invoices"],
    );
    const leads = await client`
      SELECT email_send_status, full_name, social_contact FROM email_campaign_leads
      WHERE normalized_email = ${person.email}`;
    assert.deepEqual(
      leads.map((row) => ({ ...row })),
      [{ email_send_status: "blocked", full_name: "", social_contact: "" }],
    );
    const [purchase] = await client`
      SELECT amount_minor, customer_country_snapshot, customer_full_name_snapshot,
        customer_id, outcome, telegram_user_id
      FROM purchases WHERE id = ${person.purchaseId}`;
    assert.deepEqual(
      { ...purchase },
      {
        amount_minor: 20000,
        customer_country_snapshot: "PL",
        customer_full_name_snapshot: ERASED_PERSON_NAME,
        customer_id: null,
        outcome: "succeeded",
        telegram_user_id: null,
      },
    );
    const jobs = await client<{ kind: string; status: string }[]>`
      SELECT kind, status FROM purchase_side_effects
      WHERE deduplication_key LIKE ${`erase:%:${person.run}`} ORDER BY kind`;
    assert.deepEqual(
      jobs.map((row) => `${row.kind} ${row.status}`),
      [
        "campaign_email_delivery sent",
        "choreo_access_expiry_reminder skipped",
        "purchase_success_email sent",
      ],
    );

    // The books do not change: the accounting report names the buyer by the invoice.
    assert.deepEqual(
      await generateMonthlySalesReportCsvForMonth({ reportMonth: "2025-03" }),
      reportBefore,
    );

    // The friend keeps everything, the shared Telegram account included.
    const friendCard = await readPersonCard(friend.key, `email:${friend.email}`);
    assert.equal(friendCard?.purchases.length, 1);
    assert.deepEqual(friendCard?.names, [friend.fullName]);
    assert.deepEqual(friendCard?.sameTelegram, []);
    const [binding] = await client<{ telegram_user_id: string }[]>`
      SELECT telegram_user_id FROM telegram_user_bindings
      WHERE purchase_id = ${friend.purchaseId}`;
    assert.equal(binding?.telegram_user_id, friend.telegramId);

    assert.deepEqual(await searchPeople(person.email), []);
    assert.deepEqual(await searchPeople(`gone ${person.run}`), []);
  } finally {
    await friend.cleanUp();
    await person.cleanUp();
  }
});

test("a running paid access, its first two days after the end and a fresh payment wait", async () => {
  const day = 24 * 60 * 60 * 1000;
  const from = (days: number) => new Date(Date.now() + days * day).toISOString();
  const running = await createPerson("running", { accessEnd: from(20) });
  const justEnded = await createPerson("ended", { accessEnd: from(-1) });
  const fresh = await createPerson("fresh", { boughtAt: from(-2) });

  try {
    for (const person of [running, justEnded, fresh]) {
      const before = await tablesMentioning(traces(person));
      assert.equal(await erasePerson(person.key), "blocked", person.fullName);
      assert.deepEqual(await tablesMentioning(traces(person)), before);
    }
    const card = await readPersonCard(running.key, `email:${running.email}`);
    assert.equal(card?.accesses[0]?.blocks, true);
    assert.equal(card?.recentPaymentUntil, null);
    assert.ok((await readPersonCard(fresh.key, "x"))?.recentPaymentUntil);

    // Three days after the end the bot has removed the member: nothing to wait for.
    assert.equal(
      await erasePerson(running.key, new Date(Date.now() + 23 * day)),
      "erased",
    );
  } finally {
    for (const person of [running, justEnded, fresh]) await person.cleanUp();
  }
});

test("a lifetime access is named as a loss but does not stop the erasure", async () => {
  const person = await createPerson("forever", { accessEnd: null, product: BIRTHDAY });

  try {
    const card = await readPersonCard(person.key, `email:${person.email}`);
    assert.equal(card?.accesses.length, 1);
    assert.equal(card?.accesses[0]?.blocks, false);
    assert.equal(await erasePerson(person.key), "erased");
  } finally {
    await person.cleanUp();
  }
});

test("a record without an email is a person of its own", async () => {
  const run = randomUUID().replaceAll("-", "").slice(0, 12);
  const [purchase] = await client<{ id: string }[]>`
    INSERT INTO purchases ${client({
      amount_minor: 0,
      currency: "pln",
      customer_telegram_username_snapshot: `label ${run}`,
      first_seen_at: BOUGHT,
      offer_external_id: CHOREO.offer,
      outcome: "succeeded",
      payment_intent_id: `offer_link_${run}`,
      product_external_id: CHOREO.product,
      source: "admin_offer_link",
      stripe_status: "succeeded",
    })} RETURNING id`;

  try {
    const [found] = await searchPeople(run);
    assert.equal(found?.key, `purchase:${purchase!.id}`);
    assert.equal(await erasePerson({ id: purchase!.id, kind: "purchase" }), "erased");
    assert.deepEqual(await searchPeople(run), []);
    assert.equal(
      await erasePerson({ email: `nobody-${run}@example.test`, kind: "email" }),
      "not_found",
    );
  } finally {
    await client`DELETE FROM purchases WHERE id = ${purchase!.id}`;
  }
});
