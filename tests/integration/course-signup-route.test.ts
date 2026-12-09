import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

const signup = async (body: Record<string, unknown>) => {
  const { POST } = await import("@/app/api/course-signup/route");
  return POST(
    new Request("http://localhost/api/course-signup", {
      body: JSON.stringify({
        consentAccepted: true,
        fullName: "Waitlist Test",
        locale: "ru",
        socialContact: "@waitlist_test",
        ...body,
      }),
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}`,
      },
      method: "POST",
    }),
  );
};

const rowsFor = (email: string) =>
  client<{ count: number }[]>`
    SELECT count(*)::int AS count FROM email_campaign_leads WHERE normalized_email = ${email}
  `;

test("an address already on the waitlist gets the same answer and no second row", async () => {
  const email = `waitlist-${randomUUID()}@example.test`;

  try {
    const first = await signup({ email });
    const second = await signup({ email });

    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { status: "registered" });
    // The form tells nobody whether the address was already there.
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), { status: "registered" });
    assert.equal((await rowsFor(email))[0]?.count, 1);
  } finally {
    await client`DELETE FROM email_campaign_leads WHERE normalized_email = ${email}`;
  }
});

test("a filled bot trap looks registered and stores nothing", async () => {
  const email = `waitlist-trap-${randomUUID()}@example.test`;

  const response = await signup({ email, website: "https://spam.example" });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "registered" });
  assert.equal((await rowsFor(email))[0]?.count, 0);
});
