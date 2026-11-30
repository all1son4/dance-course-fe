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
 * takes nothing, the last seat goes to exactly one of two racing people and closes
 * the round, and a buyer is recognised even when two customers share an email.
 * Every form carries this run's slug prefix and is deleted afterwards.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().slice(0, 8);

after(async () => {
  await client`DELETE FROM signup_forms WHERE slug LIKE ${`t${run}-%`}`;
  await client`DELETE FROM customers WHERE normalized_email LIKE ${`%@${run}.test`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createOpenForm = async (
  name: string,
  round: { seatLimit?: number | null; closesAt?: Date | null } = {},
) => {
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, description_en, published_at)
    VALUES (${`t${run}-${name}`}, 'Test form', 'A form for tests.', now())
    RETURNING id`;
  const [openRound] = await client<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at, seat_limit, closes_at)
    VALUES (${form.id}, '4.0', true, now(), ${round.seatLimit ?? null}, ${round.closesAt ?? null})
    RETURNING id`;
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
  const key = randomUUID();
  const value = answer("replay", [
    { optionCodes: ["tech", "choreo"], questionId: question.id, textValue: null },
  ]);

  const first = await submit(target, value, key);
  const second = await submit(target, value, key);

  assert.equal(first.status, "accepted");
  assert.deepEqual(second, { ...first, closedNow: false });
  const [stored] = await client<{ codes: string[]; total: number }[]>`
    SELECT
      (SELECT count(*)::int FROM signup_answers WHERE round_id = ${target.roundId}) AS total,
      (SELECT option_codes FROM signup_answer_values WHERE question_id = ${question.id}) AS codes`;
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

test("the last seat goes to exactly one of two racing people and closes the round", async () => {
  const target = await createOpenForm("last-seat", { seatLimit: 1 });

  const results = await Promise.all([
    submit(target, answer("racer-a")),
    submit(target, answer("racer-b")),
  ]);

  assert.deepEqual(results.map((result) => result.status).sort(), ["accepted", "closed"]);
  const accepted = results.find((result) => result.status === "accepted");
  assert.equal(accepted && "closedNow" in accepted && accepted.closedNow, true);
  const [round] = await client<{ isOpen: boolean; total: number }[]>`
    SELECT r.is_open AS "isOpen", (SELECT count(*)::int FROM signup_answers a WHERE a.round_id = r.id) AS total
    FROM signup_form_rounds r WHERE r.id = ${target.roundId}`;
  assert.deepEqual(round, { isOpen: false, total: 1 });
});

test("a buyer is recognised by email, the one with the latest purchase when two share it", async () => {
  const target = await createOpenForm("buyer");
  const email = `buyer@${run}.test`;
  const [paying] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, updated_at)
    VALUES (${email}, ${email}, '2026-01-01T00:00:00Z') RETURNING id`;
  await client`
    INSERT INTO customers (email, normalized_email, updated_at)
    VALUES (${email}, ${email}, '2026-06-01T00:00:00Z')`;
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
  assert.equal(stored.customerId, paying.id);
  await client`DELETE FROM purchases WHERE payment_intent_id = ${`pi_${run}_buyer`}`;
});
