import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The search in the admin's top bar against a real database: people with their joined
 * records as one, paid sales, form answers; short lists. Invented people only, in
 * Latin letters: the local test database has the C locale, which folds no others.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().replaceAll("-", "").slice(0, 10);
const search = async (query: string) =>
  (await import("@/db/admin-search")).searchAdmin(query);

after(async () => {
  await client`DELETE FROM signup_forms WHERE slug = ${`as${run}`}`;
  await client`DELETE FROM purchases WHERE payment_intent_id LIKE ${`pi_as_${run}_%`}`;
  await client`UPDATE customers SET merged_into_id = NULL, merged_at = NULL WHERE full_name LIKE ${`%${run}`}`;
  await client`DELETE FROM customers WHERE full_name LIKE ${`%${run}`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createClient = async (
  name: string,
  {
    instagram = null,
    into = null,
  }: { instagram?: string | null; into?: string | null } = {},
) => {
  const email = `${name.toLowerCase()}.${run}@example.test`;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name, instagram_username,
      merged_into_id, merged_at)
    VALUES (${email}, ${email}, ${`${name} ${run}`}, ${instagram}, ${into},
      ${into ? "2026-12-01T10:00:00Z" : null})
    RETURNING id`;
  return { email, id: row!.id };
};

const createPurchase = (
  suffix: string,
  { customer, name, outcome }: { customer: string; name: string; outcome: string },
) => client`
  INSERT INTO purchases (payment_intent_id, customer_id, customer_full_name_snapshot,
    amount_minor, currency, stripe_status, outcome, succeeded_at, first_seen_at,
    purchase_item_snapshot)
  VALUES (${`pi_as_${run}_${suffix}`}, ${customer}, ${name}, 20000, 'pln', ${outcome},
    ${outcome}, ${outcome === "succeeded" ? "2026-12-05T10:00:00Z" : null},
    '2026-12-05T10:00:00Z', 'Hub')`;

test("a joined record is found as the person it was joined to, once", async () => {
  const main = await createClient("Maria", { instagram: `maria.${run}` });
  const joined = await createClient("Mariia", { into: main.id });

  for (const query of [joined.email, main.email, `@maria.${run}`, run]) {
    const { people } = await search(query);
    assert.deepEqual(
      people.map(({ email, instagram, key, name }) => ({ email, instagram, key, name })),
      [
        {
          email: main.email,
          instagram: `maria.${run}`,
          key: `customer:${main.id}`,
          name: `Maria ${run}`,
        },
      ],
      query,
    );
    // A bare record says nothing about when the person was last here.
    assert.equal(people[0]!.lastAtIso, null);
  }
});

test("paid sales are found by the buyer and the payment, failed attempts are not", async () => {
  const buyer = await createClient("Olga");
  const name = `Olga ${run}`;
  await createPurchase("paid", { customer: buyer.id, name, outcome: "succeeded" });
  await createPurchase("failed", { customer: buyer.id, name, outcome: "failed" });

  const { people, purchases } = await search(`olga ${run}`);
  assert.equal(people[0]!.lastAtIso, "2026-12-05T10:00:00.000Z");
  assert.deepEqual(purchases, [
    {
      amountLabel: purchases[0]!.amountLabel,
      atIso: "2026-12-05T10:00:00.000Z",
      customerName: name,
      invoiceNumber: "",
      paymentIntentId: `pi_as_${run}_paid`,
      title: "Hub",
    },
  ]);
  assert.match(purchases[0]!.amountLabel, /200/u);
  assert.equal((await search(`pi_as_${run}_paid`)).purchases.length, 1);
});

test("answers are found by the person and the round, the newest three, with their payment", async () => {
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, title_ru)
    VALUES (${`as${run}`}, 'Improvisation', ${`Impro ${run}`}) RETURNING id`;
  const [round] = await client<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label) VALUES (${form!.id}, 'Winter') RETURNING id`;
  for (const day of [1, 2, 3, 4]) {
    await client`
      INSERT INTO signup_answers (form_id, round_id, source, full_name, submitted_at, paid_marked_at)
      VALUES (${form!.id}, ${round!.id}, 'admin', ${`Person-${day}`},
        ${`2026-12-0${day}T10:00:00Z`}, ${day === 4 ? "2026-12-06T10:00:00Z" : null})`;
  }

  const { answers } = await search(`impro ${run} winter`);
  assert.deepEqual(
    answers.map(({ form: title, isPaid, name, round: label }) => [
      title,
      label,
      name,
      isPaid,
    ]),
    [
      [`Impro ${run}`, "Winter", "Person-4", true],
      [`Impro ${run}`, "Winter", "Person-3", false],
      [`Impro ${run}`, "Winter", "Person-2", false],
    ],
  );
  assert.equal(answers[0]!.formId, form!.id);
  assert.equal((await search(`person-1 ${run}`)).answers.length, 1);
});

test("one letter, spaces and the wildcards of LIKE find nothing", async () => {
  const nothing = { answers: [], people: [], purchases: [] };
  for (const query of ["", " ", "m", `%${run}`, `_${run.slice(1)}`]) {
    assert.deepEqual(await search(query), nothing, query);
  }
});
