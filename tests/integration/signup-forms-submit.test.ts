import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import type { NormalizedSignupAnswer } from "@/lib/signup-forms/submission";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * Taking an answer: accepted once, the same submission replayed returns the same
 * row, a repeat by email or Instagram inside the round is refused, a closed round
 * takes nothing, seats are taken by payments (the admin's tick or a site purchase
 * after
 * the round opened), not by sign-ups, and a buyer is recognised even when two
 * customers share an email.
 * Every form carries this run's slug prefix and is deleted afterwards.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().slice(0, 8);

after(async () => {
  await client`
    DELETE FROM customers WHERE id IN (
      SELECT a.customer_id FROM signup_answers a JOIN signup_forms f ON f.id = a.form_id
      WHERE f.slug LIKE ${`t${run}-%`})`;
  await client`DELETE FROM signup_forms WHERE slug LIKE ${`t${run}-%`}`;
  await client`DELETE FROM customers WHERE normalized_email LIKE ${`%@${run}.test`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createOpenForm = async (
  name: string,
  round: { seatLimit?: number | null; closesAt?: Date | null } = {},
  productId: string | null = null,
) => {
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, description_en, published_at, product_id)
    VALUES (${`t${run}-${name}`}, 'Test form', 'A form for tests.', now(), ${productId})
    RETURNING id`;
  assert.ok(form);
  const [openRound] = await client<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at, seat_limit, closes_at)
    VALUES (${form.id}, '4.0', true, now(), ${round.seatLimit ?? null}, ${round.closesAt ?? null})
    RETURNING id`;
  assert.ok(openRound);
  return { formId: form.id, roundId: openRound.id };
};

const answer = (key: string, values: NormalizedSignupAnswer["values"] = []) =>
  ({
    country: null,
    email: `${key}@${run}.test`,
    fullName: `Person ${key}`,
    instagram: `${key.replace(/-/gu, "_")}.${run}`,
    normalizedEmail: `${key}@${run}.test`,
    offerId: null,
    telegram: null,
    values,
  }) satisfies NormalizedSignupAnswer;

const submit = async (
  target: { formId: string; roundId: string },
  value: NormalizedSignupAnswer,
  submissionKey = randomUUID(),
  now?: Date,
) => {
  const { submitSignupAnswer } = await import("@/db/signup-forms");
  return submitSignupAnswer({
    answer: value,
    locale: "en",
    now,
    offerId: null,
    privacyPolicyVersion: "privacy-policy-v2",
    submissionKey,
    ...target,
  });
};

test("an answer is stored once, and the same submission replayed returns it", async () => {
  const target = await createOpenForm("replay");
  const [question] = await client<{ id: string }[]>`
    INSERT INTO signup_form_questions (form_id, position, kind, label_en, options)
    VALUES (${target.formId}, 0, 'multi_choice', 'Interests',
      '[{"code":"tech","labels":{"en":"Technique"}},{"code":"choreo","labels":{"en":"Choreography"}}]'::jsonb)
    RETURNING id`;
  assert.ok(question);
  const key = randomUUID();
  const value = answer("replay", [
    { optionCodes: ["tech", "choreo"], questionId: question.id, textValue: null },
  ]);

  const first = await submit(target, value, key);
  const second = await submit(target, value, key);

  assert.equal(first.status, "accepted");
  assert.deepEqual(second, first);
  const [stored] = await client<{ codes: string[]; total: number }[]>`
    SELECT
      (SELECT count(*)::int FROM signup_answers WHERE round_id = ${target.roundId}) AS total,
      (SELECT option_codes FROM signup_answer_values WHERE question_id = ${question.id}) AS codes`;
  assert.ok(stored);
  assert.equal(stored.total, 1);
  assert.deepEqual(stored.codes, ["tech", "choreo"]);
});

test("a repeat by email or by Instagram inside the round is refused", async () => {
  const target = await createOpenForm("duplicate");
  assert.equal((await submit(target, answer("first"))).status, "accepted");

  const sameEmail = { ...answer("first"), instagram: `other.${run}` };
  const sameInstagram = {
    ...answer("first"),
    email: `other@${run}.test`,
    normalizedEmail: `other@${run}.test`,
  };
  assert.deepEqual(await submit(target, sameEmail), { status: "duplicate" });
  assert.deepEqual(await submit(target, sameInstagram), { status: "duplicate" });
});

test("a round past its closing date takes nothing", async () => {
  const target = await createOpenForm("dated", {
    closesAt: new Date("2030-01-01T00:00:00Z"),
  });
  const result = await submit(
    target,
    answer("late"),
    randomUUID(),
    new Date("2030-01-02T00:00:00Z"),
  );
  assert.deepEqual(result, { status: "closed" });
});

test("a retry whose first answer was stored before the round closed is still accepted", async () => {
  const target = await createOpenForm("retry-after-close", {
    closesAt: new Date("2030-01-01T00:00:00Z"),
  });
  const key = randomUUID();
  const value = answer("retry-after-close");
  const first = await submit(target, value, key, new Date("2029-12-31T23:59:58Z"));
  assert.equal(first.status, "accepted");
  // The response was lost; the browser sends the same submission after midnight.
  assert.deepEqual(
    await submit(target, value, key, new Date("2030-01-01T00:00:05Z")),
    first,
  );
  // A new submission after the date is refused.
  assert.deepEqual(
    await submit(
      target,
      answer("after-close"),
      randomUUID(),
      new Date("2030-01-01T00:00:05Z"),
    ),
    { status: "closed" },
  );
});

test("a round closed by hand or archived takes nothing; another form's round is not found", async () => {
  const closed = await createOpenForm("closed-by-hand");
  await client`UPDATE signup_form_rounds SET is_open = false, closed_at = now() WHERE id = ${closed.roundId}`;
  assert.deepEqual(await submit(closed, answer("by-hand")), { status: "closed" });

  const archived = await createOpenForm("archived-round");
  await client`
    UPDATE signup_form_rounds SET is_open = false, closed_at = now(), archived_at = now()
    WHERE id = ${archived.roundId}`;
  assert.deepEqual(await submit(archived, answer("archived")), { status: "closed" });

  const other = await createOpenForm("other-form");
  assert.deepEqual(
    await submit({ formId: other.formId, roundId: closed.roundId }, answer("mixed")),
    { status: "not_found" },
  );
});

test("sign-ups beyond the limit are taken until the seats are paid for by hand", async () => {
  const target = await createOpenForm("paid-by-hand", { seatLimit: 1 });

  assert.equal((await submit(target, answer("first-hand"))).status, "accepted");
  assert.equal((await submit(target, answer("second-hand"))).status, "accepted");

  await client`
    UPDATE signup_answers SET paid_marked_at = now()
    WHERE round_id = ${target.roundId} AND normalized_email = ${`first-hand@${run}.test`}`;
  assert.deepEqual(await submit(target, answer("third-hand")), { status: "full" });
});

test("a site purchase of the bound product after the round opened takes a seat", async () => {
  const code = `test-${run}-seat`;
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${code}, ${`prd_${code}`}, ${code}, 'course', 'Seat test', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  assert.ok(product);
  const target = await createOpenForm("paid-on-site", { seatLimit: 1 }, product.id);
  const buyer = answer("buyer-seat");
  assert.equal((await submit(target, buyer)).status, "accepted");

  // Bought before the round opened: an earlier cycle, not this seat.
  await client`
    INSERT INTO purchases (payment_intent_id, product_id, customer_email_snapshot, amount_minor, currency, stripe_status, outcome, source, succeeded_at)
    VALUES (${`pi_${run}_old`}, ${product.id}, ${buyer.email.toUpperCase()}, 5000, 'pln', 'succeeded', 'succeeded', 'stripe', '2020-01-01T00:00:00Z')`;
  assert.equal((await submit(target, answer("still-open"))).status, "accepted");

  await client`
    INSERT INTO purchases (payment_intent_id, product_id, customer_instagram_username_snapshot, amount_minor, currency, stripe_status, outcome, source, succeeded_at)
    VALUES (${`pi_${run}_new`}, ${product.id}, ${buyer.instagram}, 5000, 'pln', 'succeeded', 'succeeded', 'stripe', now())`;
  assert.deepEqual(await submit(target, answer("too-late")), { status: "full" });

  await client`DELETE FROM purchases WHERE payment_intent_id LIKE ${`pi_${run}_%`}`;
  await client`DELETE FROM signup_forms WHERE product_id = ${product.id}`;
  await client`DELETE FROM products WHERE id = ${product.id}`;
});

// One customer per address since migration 0040 (the email index is unique).
test("a buyer is recognised by email", async () => {
  const target = await createOpenForm("buyer");
  const email = `buyer@${run}.test`;
  const [paying] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, updated_at)
    VALUES (${email}, ${email}, '2026-01-01T00:00:00Z') RETURNING id`;
  assert.ok(paying);
  await client`
    INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status, outcome, succeeded_at)
    VALUES (${`pi_${run}_buyer`}, ${paying.id}, 5000, 'pln', 'succeeded', 'succeeded', '2026-03-01T00:00:00Z')`;

  const result = await submit(target, {
    ...answer("buyer"),
    email,
    normalizedEmail: email,
  });

  assert.equal(result.status, "accepted");
  const [stored] = await client<{ customerId: string | null }[]>`
    SELECT customer_id AS "customerId" FROM signup_answers WHERE round_id = ${target.roundId}`;
  assert.ok(stored);
  assert.equal(stored.customerId, paying.id);
  await client`DELETE FROM purchases WHERE payment_intent_id = ${`pi_${run}_buyer`}`;
});

const clientOf = async (answerEmail: string) => {
  const [row] = await client<
    {
      country: string | null;
      customerId: string | null;
      email: string | null;
      fullName: string | null;
      instagram: string | null;
    }[]
  >`
    SELECT a.customer_id AS "customerId", c.normalized_email AS email,
      c.full_name AS "fullName", c.instagram_username AS instagram, c.country
    FROM signup_answers a LEFT JOIN customers c ON c.id = a.customer_id
    WHERE a.normalized_email = ${answerEmail}`;
  return row;
};

test("an accepted answer puts its author in the client base", async () => {
  const target = await createOpenForm("new-client");
  const value = { ...answer("newcomer"), country: "CZ" };

  assert.equal((await submit(target, value)).status, "accepted");

  const { customerId, ...made } = (await clientOf(value.normalizedEmail)) ?? {};
  assert.ok(customerId);
  assert.deepEqual(made, {
    country: "CZ",
    email: value.normalizedEmail,
    fullName: value.fullName,
    instagram: value.instagram,
  });
});

test("an answer fills only the empty fields of a known client", async () => {
  const target = await createOpenForm("known-client");
  const email = `known@${run}.test`;
  const [known] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name, instagram_username, country)
    VALUES (${email}, ${email}, 'Old Name', '  ', 'PL') RETURNING id`;

  const value = {
    ...answer("known"),
    country: "CZ",
    email,
    fullName: "New Name",
    normalizedEmail: email,
    telegram: "@known_tg",
  };
  assert.equal((await submit(target, value)).status, "accepted");

  const [row] = await client<
    { country: string; fullName: string; instagram: string; telegram: string }[]
  >`
    SELECT full_name AS "fullName", instagram_username AS instagram,
      telegram_username AS telegram, country
    FROM customers WHERE id = ${known!.id}`;
  // Name and country were there and stay; the blank Instagram and Telegram are filled.
  assert.deepEqual(row, {
    country: "PL",
    fullName: "Old Name",
    instagram: value.instagram,
    telegram: "@known_tg",
  });
  assert.equal((await clientOf(email))?.customerId, known!.id);
});

test("the same Instagram with a new email is a client of its own; a refused repeat makes none", async () => {
  const first = await createOpenForm("same-ig-1");
  const second = await createOpenForm("same-ig-2");
  const original = answer("ig-original");
  const otherEmail = {
    ...answer("ig-other"),
    instagram: original.instagram,
  };

  assert.equal((await submit(first, original)).status, "accepted");
  assert.equal((await submit(second, otherEmail)).status, "accepted");
  const one = await clientOf(original.normalizedEmail);
  const two = await clientOf(otherEmail.normalizedEmail);
  assert.ok(one?.customerId && two?.customerId);
  assert.notEqual(one.customerId, two.customerId);

  // The same Instagram again in the first round is a repeat: refused, and no client.
  const repeat = { ...answer("ig-repeat"), instagram: original.instagram };
  assert.equal((await submit(first, repeat)).status, "duplicate");
  const [made] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count FROM customers WHERE normalized_email = ${repeat.normalizedEmail}`;
  assert.equal(made?.count, 0);
});
