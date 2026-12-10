import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The public door of a sign-up form, `/api/signup/[slug]` (audit 2026-12-08,
 * section 5): a foreign site, a filled bot trap, a forged submission key, a form
 * that is not published and a missing consent all leave the database untouched;
 * a real answer is stored once and its repeat is told apart.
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

const createForm = async (
  name: string,
  { published = true, open = true }: { published?: boolean; open?: boolean } = {},
) => {
  const slug = `t${run}-${name}`;
  const [form] = await client<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, description_en, published_at)
    VALUES (${slug}, 'Test form', 'A form for tests.', ${published ? new Date() : null})
    RETURNING id`;
  assert.ok(form);
  if (open) {
    await client`
      INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at)
      VALUES (${form.id}, '4.0', true, now())`;
  }
  return { formId: form.id, slug };
};

const answersOf = async (formId: string) => {
  const [row] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM signup_answers a JOIN signup_form_rounds r ON r.id = a.round_id
    WHERE r.form_id = ${formId}`;
  return row?.count ?? 0;
};

const person = (key: string) => ({
  consentAccepted: true,
  email: `${key}@${run}.test`,
  fullName: `Person ${key}`,
  instagram: `${key}_${run}`,
  locale: "en",
  submissionKey: randomUUID(),
});

const post = async (
  slug: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) => {
  const { POST } = await import("@/app/api/signup/[slug]/route");
  return POST(
    new Request(`http://localhost/api/signup/${slug}`, {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        // Each request its own address, so the per-address limit never decides a test.
        "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}`,
        ...headers,
      },
      method: "POST",
    }),
    { params: Promise.resolve({ slug }) },
  );
};

test("a real answer is stored once and its repeat is told apart", async () => {
  const form = await createForm("happy");

  const first = await post(form.slug, person("ola"));
  const repeat = await post(form.slug, person("ola"));

  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { status: "accepted" });
  assert.equal(repeat.status, 200);
  assert.deepEqual(await repeat.json(), { status: "duplicate" });
  assert.equal(await answersOf(form.formId), 1);
});

test("a request from another site is refused before anything is read", async () => {
  const form = await createForm("origin");

  const response = await post(form.slug, person("foreign"), {
    origin: "https://evil.example",
  });

  assert.equal(response.status, 403);
  assert.equal((await response.json()).errorCode, "invalid_origin");
  assert.equal(await answersOf(form.formId), 0);
});

test("a filled bot trap looks accepted and stores nothing", async (t) => {
  const form = await createForm("trap");
  t.mock.method(console, "warn", () => undefined);
  t.mock.method(console, "error", () => undefined);

  const response = await post(form.slug, { ...person("bot"), website: "http://spam" });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "accepted" });
  assert.equal(await answersOf(form.formId), 0);
});

test("a submission key that is not a UUID is refused", async () => {
  const form = await createForm("key");

  const response = await post(form.slug, { ...person("key"), submissionKey: "1; DROP" });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).errorCode, "invalid_submission_key");
  assert.equal(await answersOf(form.formId), 0);
});

test("an unknown slug and an unpublished form both answer 404", async () => {
  const draft = await createForm("draft", { published: false });

  const unknown = await post(`t${run}-missing`, person("nobody"));
  const unpublished = await post(draft.slug, person("early"));

  assert.equal(unknown.status, 404);
  assert.equal(unpublished.status, 404);
  assert.equal(await answersOf(draft.formId), 0);
});

test("a form with no open round answers «closed»", async () => {
  const form = await createForm("closed", { open: false });

  const response = await post(form.slug, person("late"));

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { status: "closed" });
});

test("without the consent tick nothing is stored and the field is named", async () => {
  const form = await createForm("consent");

  const response = await post(form.slug, {
    ...person("noconsent"),
    consentAccepted: false,
  });

  assert.equal(response.status, 422);
  const body = (await response.json()) as {
    errors: Record<string, string>;
    status: string;
  };
  assert.equal(body.status, "invalid");
  assert.equal(body.errors.consent, "required");
  assert.equal(await answersOf(form.formId), 0);
});
