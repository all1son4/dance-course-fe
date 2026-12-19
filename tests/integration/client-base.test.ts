import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { listClientBase } from "@/db/client-base";
import { readPersonCard, searchPeople } from "@/db/person-data";
import { erasePerson } from "@/db/person-erasure";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The client base against a real database: the list
 * holds every client with what the filters need, the card is opened by the client
 * record (an email is not required), and erasing a client takes their marks, form
 * lines and «разные люди» pairs with them.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().replaceAll("-", "").slice(0, 10);

after(async () => {
  await client`DELETE FROM purchases WHERE payment_intent_id LIKE ${`pi_cb_${run}_%`}`;
  await client`DELETE FROM signup_forms WHERE slug LIKE ${`cb${run}-%`}`;
  await client`DELETE FROM customer_marks WHERE label LIKE ${`%${run}`}`;
  await client`DELETE FROM customers WHERE full_name LIKE ${`%${run}`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const CHOREO_OFFER = "off_5DxR2mL8qJ4v";

const createClient = async (
  name: string,
  values: { email?: string | null; telegramUserId?: string; country?: string } = {},
) => {
  const email = values.email === undefined ? `${name}.${run}@example.test` : values.email;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name, country, telegram_user_id, telegram_username)
    VALUES (${email}, ${email}, ${`${name} ${run}`}, ${values.country ?? null},
      ${values.telegramUserId ?? null}, ${values.telegramUserId ? `@tg_${run}` : null})
    RETURNING id`;
  return row!.id;
};

test("the list holds every client with its line, filters and last action", async () => {
  const buyer = await createClient("Buyer", { country: "PL" });
  const former = await createClient("Former");
  await client`
    INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status,
      outcome, succeeded_at, first_seen_at, offer_external_id, product_external_id)
    VALUES (${`pi_cb_${run}_1`}, ${buyer}, 12000, 'pln', 'succeeded', 'succeeded',
      '2026-11-24T10:00:00Z', '2026-11-24T10:00:00Z', ${CHOREO_OFFER}, 'prd_2QfH8nW5cK3y')`;
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, title_ru, description_en)
    VALUES (${`cb${run}-impro`}, 'Impro', 'Импро', 'A form.') RETURNING id`;
  await client`
    INSERT INTO customer_form_traces (customer_id, form_id, form_title, round_label, submitted_at, paid)
    VALUES (${former}, ${form!.id}, 'Импро', 'Январь', '2025-01-12T10:00:00Z', false)`;

  const list = await listClientBase();
  const buyerRow = list.clients.find((row) => row.key === `customer:${buyer}`);
  const formerRow = list.clients.find((row) => row.key === `customer:${former}`);

  assert.ok(buyerRow && formerRow);
  assert.equal(buyerRow.buyer, true);
  assert.equal(buyerRow.country, "PL");
  assert.equal(buyerRow.lastActivityIso, "2026-11-24T10:00:00.000Z");
  assert.equal(buyerRow.purchases, 1);
  assert.equal(buyerRow.highlight.kind, "purchase");
  assert.equal(buyerRow.highlight.atIso, "2026-11-24T10:00:00.000Z");
  assert.equal(formerRow.buyer, false);
  assert.deepEqual(formerRow.highlight, {
    atIso: "2025-01-12T10:00:00.000Z",
    form: "Импро",
    kind: "form",
    round: "Январь",
  });
  assert.deepEqual(formerRow.filters, [`form:${form!.id}`]);
  assert.ok(list.filters.some((option) => option.key === `form:${form!.id}`));
  assert.ok(buyerRow.filters.some((key) => key.startsWith("product:")));
});

test("a client known only by Telegram is found, opened and erased by the record", async () => {
  const telegramUserId = `77${run.replace(/\D/gu, "").slice(0, 8)}1`;
  const person = await createClient("Telegram", { email: null, telegramUserId });
  const other = await createClient("Other");
  const [mark] = await client<{ id: string }[]>`
    INSERT INTO customer_marks (label, position)
    VALUES (${`Ждёт ${run}`}, (SELECT coalesce(max(position), -1) + 1 FROM customer_marks))
    RETURNING id`;
  await client`INSERT INTO customer_mark_links (customer_id, mark_id) VALUES (${person}, ${mark!.id})`;
  const [low, high] = [person, other].sort();
  await client`
    INSERT INTO customer_distinct_pairs (customer_id, other_customer_id) VALUES (${low!}, ${high!})`;
  await client`
    INSERT INTO customer_form_traces (customer_id, form_title, round_label, submitted_at, paid)
    VALUES (${person}, 'Импро', 'Январь', '2025-01-12T10:00:00Z', true)`;

  const found = await searchPeople(`Telegram ${run}`);
  assert.deepEqual(
    found.map((row) => row.key),
    [`customer:${person}`],
  );

  const card = await readPersonCard(
    { id: person, kind: "customer" },
    `customer:${person}`,
  );
  assert.ok(card?.client);
  assert.equal(card.client.telegramOnly, true);
  assert.deepEqual(card.emails, []);
  assert.deepEqual(card.forms, [
    {
      atIso: "2025-01-12T10:00:00.000Z",
      form: "Импро",
      paid: true,
      removedIso: card.forms[0]!.removedIso,
      round: "Январь",
    },
  ]);
  assert.ok(card.forms[0]!.removedIso);

  assert.equal(await erasePerson({ id: person, kind: "customer" }), "erased");
  for (const table of ["customer_mark_links", "customer_form_traces"] as const) {
    const [left] = await client<{ total: number }[]>`
      SELECT count(*)::int AS total FROM ${client(table)} WHERE customer_id = ${person}`;
    assert.equal(left?.total, 0, table);
  }
  const [pairs] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM customer_distinct_pairs
    WHERE customer_id = ${person} OR other_customer_id = ${person}`;
  assert.equal(pairs?.total, 0);
  const [gone] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM customers WHERE id = ${person}`;
  assert.equal(gone?.total, 0);
});

test("the card offers the values a form brought, without changing the record", async () => {
  const email = `diff.${run}@example.test`;
  const person = await createClient("Diff", { country: "PL", email });
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, description_en)
    VALUES (${`cb${run}-diff`}, 'Offline', 'A form.') RETURNING id`;
  const [round] = await client<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at)
    VALUES (${form!.id}, 'Март', true, now()) RETURNING id`;
  await client`
    INSERT INTO signup_answers (form_id, round_id, source, full_name, email, normalized_email,
      country, customer_id, submitted_at)
    VALUES (${form!.id}, ${round!.id}, 'admin', ${`Diff ${run}`}, ${email}, ${email}, 'CZ',
      ${person}, '2027-03-12T10:00:00Z')`;

  const card = await readPersonCard(
    { id: person, kind: "customer" },
    `customer:${person}`,
  );

  assert.deepEqual(card?.client?.choices, [
    {
      current: "PL",
      field: "country",
      options: [
        { atIso: "2027-03-12T10:00:00.000Z", source: "анкета Offline", value: "CZ" },
      ],
    },
  ]);
  assert.equal(card?.client?.lastActivity.what, "анкета Offline");
  // Without a purchase the client is kept 24 months after their last own action.
  assert.equal(card?.client?.keptUntilIso, "2029-03-12T10:00:00.000Z");
  const [row] = await client<{ country: string }[]>`
    SELECT country FROM customers WHERE id = ${person}`;
  assert.equal(row?.country, "PL");
});

test("several Telegram handles: one main in the card, the others offered with source and date", async () => {
  const { dismissClientValue, takeClientValue } = await import("@/db/client-tools");
  const telegramUserId = `79${run.replace(/\D/gu, "").padEnd(8, "3").slice(0, 8)}`;
  const person = await createClient("Several", { telegramUserId });
  await client`UPDATE customers SET telegram_username = ${`@main_${run}`} WHERE id = ${person}`;
  const purchase = async (
    suffix: string,
    values: { source: string; telegram: string; at: string },
  ) => {
    const [row] = await client<{ id: string }[]>`
      INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status,
        outcome, succeeded_at, first_seen_at, source, customer_telegram_username_snapshot)
      VALUES (${`pi_cb_${run}_${suffix}`}, ${person}, 0, 'pln', 'succeeded', 'succeeded',
        ${values.at}, ${values.at}, ${values.source}, ${values.telegram})
      RETURNING id`;
    return row!.id;
  };
  // An old manual access kept the admin's «Для кого» label in the Telegram field.
  await purchase("label", {
    at: "2026-08-07T10:00:00Z",
    source: "admin_offer_link",
    telegram: `Ola Nowak ${run}`,
  });
  const paid = await purchase("paid", {
    at: "2026-09-01T10:00:00Z",
    source: "stripe",
    telegram: `@paid_${run}`,
  });
  await purchase("typed", {
    at: "2026-09-02T10:00:00Z",
    source: "stripe",
    telegram: `Ola ${run}`,
  });
  await client`
    INSERT INTO telegram_user_bindings (purchase_id, telegram_user_id, telegram_username, status,
      bound_at, last_seen_at)
    VALUES (${paid}, ${telegramUserId}, ${`joined_${run}`}, 'active',
      '2026-09-03T10:00:00Z', '2026-09-03T10:00:00Z')`;
  const read = () =>
    readPersonCard({ id: person, kind: "customer" }, `customer:${person}`);

  const card = await read();
  assert.deepEqual(card?.telegram, [`main_${run}`]);
  assert.deepEqual(
    card?.client?.choices.find((choice) => choice.field === "telegram"),
    {
      current: `main_${run}`,
      field: "telegram",
      options: [
        {
          atIso: "2026-09-03T10:00:00.000Z",
          source: "вход в чат",
          value: `joined_${run}`,
        },
        { atIso: "2026-09-01T10:00:00.000Z", source: "оплата", value: `paid_${run}` },
      ],
    },
  );
  assert.deepEqual(
    card?.purchases.map((row) => row.label),
    [`В поле Telegram: Ola ${run}`, null, `Для кого: Ola Nowak ${run}`],
  );

  // The admin puts the paid handle in the card; the previous one was only in the record.
  assert.deepEqual(await takeClientValue(person, "telegram", `@paid_${run}`), {
    ok: true,
  });
  // And turns the join's handle down, written as the card shows it.
  assert.deepEqual(await dismissClientValue(person, "telegram", `@Joined_${run}`), {
    ok: true,
  });
  assert.deepEqual(await dismissClientValue(person, "telegram", `joined_${run}`), {
    ok: true,
  });
  const after = await read();
  assert.deepEqual(after?.telegram, [`paid_${run}`]);
  assert.equal(
    after?.client?.choices.some((choice) => choice.field === "telegram"),
    false,
  );
  assert.deepEqual(await dismissClientValue(randomUUID(), "telegram", "x"), {
    error: "not_found",
    ok: false,
  });

  // What the admin turned down goes with the person.
  await client`DELETE FROM purchases WHERE customer_id = ${person}`;
  assert.equal(await erasePerson({ id: person, kind: "customer" }), "erased");
  const [left] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM customer_dismissed_values WHERE customer_id = ${person}`;
  assert.equal(left?.total, 0);
});

test("the backfill gives answers and Telegram-only invitations a client, and ties nothing ambiguous", async () => {
  const { getDatabase } = await import("@/db/client");
  const { backfillClientBaseIn } = await import("@/db/client-base-backfill");
  const { sql } = await import("drizzle-orm");
  const ROLLBACK = new Error("rollback_backfill_fixture");
  const digits = run.replace(/\D/gu, "").padEnd(8, "7").slice(0, 8);
  const lonely = `81${digits}`;
  const known = `82${digits}`;

  await assert.rejects(
    getDatabase().transaction(async (tx) => {
      const one = async <T>(query: ReturnType<typeof sql>) =>
        ((await tx.execute(query)) as unknown as T[])[0]!;
      const knownClient = await one<{ id: string }>(sql`
        INSERT INTO customers (email, normalized_email, full_name)
        VALUES (${`known.${run}@example.test`}, ${`known.${run}@example.test`}, ${`Known ${run}`})
        RETURNING id`);
      const form = await one<{ id: string }>(sql`
        INSERT INTO signup_forms (slug, title_en, description_en)
        VALUES (${`cb${run}-backfill`}, 'Backfill', 'A form.') RETURNING id`);
      const round = await one<{ id: string }>(sql`
        INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at)
        VALUES (${form.id}, 'Март', true, now()) RETURNING id`);
      const answer = (name: string, email: string | null) => sql`
        INSERT INTO signup_answers (form_id, round_id, source, full_name, email, normalized_email, instagram_username)
        VALUES (${form.id}, ${round.id}, 'admin', ${`${name} ${run}`}, ${email}, ${email}, NULL)
        RETURNING id`;
      const newcomer = await one<{ id: string }>(
        answer("Newcomer", `new.${run}@example.test`),
      );
      const returning = await one<{ id: string }>(
        answer("Returning", `known.${run}@example.test`),
      );
      const bare = await one<{ id: string }>(answer("Bare", null));

      const invitation = await one<{ id: string }>(sql`
        INSERT INTO purchases (payment_intent_id, amount_minor, currency, stripe_status, outcome, source, telegram_user_id)
        VALUES (${`pi_cb_${run}_lonely`}, 0, 'pln', 'succeeded', 'succeeded', 'admin_offer_link', ${lonely})
        RETURNING id`);
      await tx.execute(sql`
        INSERT INTO access_entitlements (purchase_id, access_key, delivery_channel, access_workflow,
          status, external_target_type, telegram_user_id)
        VALUES (${invitation.id}, 'primary', 'telegram', 'telegram-chat', 'activated', 'telegram_chat', ${lonely})`);
      await tx.execute(sql`
        INSERT INTO telegram_user_bindings (purchase_id, telegram_user_id, telegram_username, chat_id, status, bound_at, last_seen_at)
        VALUES (${invitation.id}, ${lonely}, ${`lonely_${run}`}, ${`chat_${run}`}, 'active', now(), now())`);
      await tx.execute(sql`
        INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status, outcome, telegram_user_id)
        VALUES (${`pi_cb_${run}_known_paid`}, ${knownClient.id}, 5000, 'pln', 'succeeded', 'succeeded', ${known})`);
      const ambiguous = await one<{ id: string }>(sql`
        INSERT INTO purchases (payment_intent_id, amount_minor, currency, stripe_status, outcome, source, telegram_user_id)
        VALUES (${`pi_cb_${run}_known_gift`}, 0, 'pln', 'succeeded', 'succeeded', 'admin_offer_link', ${known})
        RETURNING id`);

      const report = await backfillClientBaseIn(tx, new Date("2026-12-13T10:00:00Z"));
      assert.ok(report.answersWithNewClient >= 1 && report.answersLinkedToExisting >= 1);
      assert.ok(
        report.answersWithoutContact >= 1 && report.telegramOnExistingClient >= 1,
      );

      const clientOf = async (answerId: string) =>
        (
          await one<{ customer_id: string | null }>(
            sql`SELECT customer_id FROM signup_answers WHERE id = ${answerId}`,
          )
        ).customer_id;
      assert.equal(await clientOf(returning.id), knownClient.id);
      assert.ok(await clientOf(newcomer.id));
      assert.notEqual(await clientOf(newcomer.id), knownClient.id);
      assert.equal(await clientOf(bare.id), null);

      const made = await one<{
        customer_id: string;
        handle: string;
        right_customer: string;
      }>(sql`
        SELECT p.customer_id, c.telegram_username AS handle,
          (SELECT e.customer_id FROM access_entitlements e WHERE e.purchase_id = p.id) AS right_customer
        FROM purchases p JOIN customers c ON c.id = p.customer_id
        WHERE p.id = ${invitation.id} AND c.telegram_user_id = ${lonely} AND c.normalized_email IS NULL`);
      assert.equal(made.handle, `@lonely_${run}`);
      assert.equal(made.right_customer, made.customer_id);
      // The account is also on another client's purchase: left for the owner to decide.
      const left = await one<{ customer_id: string | null }>(
        sql`SELECT customer_id FROM purchases WHERE id = ${ambiguous.id}`,
      );
      assert.equal(left.customer_id, null);

      // A second run finds nothing more of these.
      const again = await backfillClientBaseIn(tx, new Date("2026-12-13T10:00:00Z"));
      const lonelyClients = await one<{ total: number }>(
        sql`SELECT count(*)::int AS total FROM customers WHERE telegram_user_id = ${lonely}`,
      );
      assert.equal(lonelyClients.total, 1);
      assert.equal(again.answersWithNewClient, 0);
      throw ROLLBACK;
    }),
    (error) => error === ROLLBACK,
  );
});

test("the night erases clients past their day, keeps buyers, Anna's keeps and the waitlist", async () => {
  const { deleteExpiredClients, listSoonDeletedClients } =
    await import("@/db/client-retention");
  const { keepClientOneMoreYear } = await import("@/db/client-tools");
  const now = new Date();
  const old = "2020-01-10T10:00:00Z";
  const trace = (customerId: string, at: string) => client`
    INSERT INTO customer_form_traces (customer_id, form_title, round_label, submitted_at, paid)
    VALUES (${customerId}, 'Импро', 'Январь', ${at}, false)`;

  const expired = await createClient("Expired");
  await trace(expired, old);
  await client`
    INSERT INTO email_campaign_leads (lead_id, campaign_key, full_name, email, normalized_email)
    VALUES (${`lead_${run}`}, 'first-touch', ${`Expired ${run}`}, ${`Expired.${run}@example.test`},
      ${`Expired.${run}@example.test`})`;
  const failed = await createClient("Failed");
  await client`
    INSERT INTO purchases (payment_intent_id, customer_id, customer_email_snapshot,
      customer_full_name_snapshot, amount_minor, currency, stripe_status, outcome, first_seen_at)
    VALUES (${`pi_cb_${run}_failed`}, ${failed}, ${`failed.${run}@example.test`}, ${`Failed ${run}`},
      5000, 'pln', 'requires_payment_method', 'failed', ${old})`;
  const kept = await createClient("Kept");
  await trace(kept, old);
  assert.deepEqual(await keepClientOneMoreYear(kept, "Ждёт офлайн весной", now), {
    ok: true,
  });
  const buyer = await createClient("OldBuyer");
  await client`
    INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status,
      outcome, succeeded_at, first_seen_at)
    VALUES (${`pi_cb_${run}_oldbuyer`}, ${buyer}, 5000, 'pln', 'succeeded', 'succeeded', ${old}, ${old})`;
  const soon = await createClient("Soon");
  const almost = new Date(now);
  almost.setUTCMonth(almost.getUTCMonth() - 24);
  almost.setUTCDate(almost.getUTCDate() + 10);
  await trace(soon, almost.toISOString());

  const soonKeys = (await listSoonDeletedClients(now)).map((row) => row.key);
  assert.ok(soonKeys.includes(`customer:${soon}`));
  assert.ok(!soonKeys.includes(`customer:${kept}`));
  assert.ok(!soonKeys.includes(`customer:${buyer}`));

  // The rules here, not the nightly limit (its own test below).
  await deleteExpiredClients(now, Number.MAX_SAFE_INTEGER);

  const alive = async (id: string) =>
    (
      await client<
        { total: number }[]
      >`SELECT count(*)::int AS total FROM customers WHERE id = ${id}`
    )[0]!.total === 1;
  assert.equal(await alive(expired), false);
  assert.equal(await alive(failed), false);
  assert.equal(await alive(kept), true);
  assert.equal(await alive(buyer), true);
  assert.equal(await alive(soon), true);
  // The waitlist row keeps its own consent and its own date.
  const [lead] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM email_campaign_leads WHERE lead_id = ${`lead_${run}`}`;
  assert.equal(lead?.total, 1);
  // A failed attempt's copy of the person is erased like on a request.
  const [attempt] = await client<{ email: string | null; name: string }[]>`
    SELECT customer_email_snapshot AS email, customer_full_name_snapshot AS name
    FROM purchases WHERE payment_intent_id = ${`pi_cb_${run}_failed`}`;
  assert.deepEqual(attempt, { email: null, name: "Данные стёрты" });
  await client`DELETE FROM email_campaign_leads WHERE lead_id = ${`lead_${run}`}`;
});

test("the night erases at most ten clients, the earliest first, the rest on the next night", async () => {
  const { deleteExpiredClients } = await import("@/db/client-retention");
  const { CLIENT_ERASURES_PER_NIGHT } = await import("@/lib/admin/client-base");
  const now = new Date();
  const ids: string[] = [];
  // Days in 1990: earlier than anything else in the shared test database, so this
  // night's share is theirs.
  for (let day = 1; day <= CLIENT_ERASURES_PER_NIGHT + 2; day += 1) {
    const id = await createClient(`Capped${day}`);
    await client`
      INSERT INTO customer_form_traces (customer_id, form_title, round_label, submitted_at, paid)
      VALUES (${id}, 'Импро', 'Январь', ${`1990-01-${String(day).padStart(2, "0")}T10:00:00Z`}, false)`;
    ids.push(id);
  }
  const alive = async () => {
    const rows = await client<{ id: string }[]>`
      SELECT id FROM customers WHERE id = ANY(${ids}::uuid[])`;
    const left = new Set(rows.map((row) => row.id));
    return ids.filter((id) => left.has(id));
  };

  assert.equal(await deleteExpiredClients(now), CLIENT_ERASURES_PER_NIGHT);
  assert.deepEqual(await alive(), ids.slice(CLIENT_ERASURES_PER_NIGHT));

  await deleteExpiredClients(now);
  assert.deepEqual(await alive(), []);
});
