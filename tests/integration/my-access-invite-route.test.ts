import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { createMyAccessToken } from "@/lib/my-access/link";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * «Прислать новую ссылку» on «Мой доступ», `/api/access/invite` (audit 2026-12-08,
 * section 5): only a signed link opens it, and only for a card on that person's own
 * page that offers a new link right now. Anything else stops before an email, a
 * Telegram call or a write. Customers carry this run's email domain and are
 * deleted afterwards.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;
const SECRET = "my-access-invite-route-test-secret-0123456789";
process.env.ACCESS_LINK_SECRET = SECRET;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().slice(0, 8);

after(async () => {
  await client`DELETE FROM customers WHERE normalized_email LIKE ${`%@${run}.test`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createCustomer = async (key: string) => {
  const email = `${key}@${run}.test`;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name)
    VALUES (${email}, ${email}, ${`Person ${key}`})
    RETURNING id`;
  assert.ok(row);
  return row.id;
};

const post = async (body: Record<string, unknown>) => {
  const { POST } = await import("@/app/api/access/invite/route");
  return POST(
    new Request("http://localhost/api/access/invite", {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 200) + 1}`,
      },
      method: "POST",
    }),
  );
};

const forbidOutsideCalls = (t: test.TestContext) =>
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("a refused request must not send anything");
  });

test("without the link secret the endpoint does not exist", async (t) => {
  const fetchMock = forbidOutsideCalls(t);
  const customerId = await createCustomer("nosecret");
  const token = createMyAccessToken(customerId);
  delete process.env.ACCESS_LINK_SECRET;
  t.after(() => {
    process.env.ACCESS_LINK_SECRET = SECRET;
  });

  const response = await post({ card: `group:${randomUUID()}`, k: token });

  assert.equal(response.status, 404);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("a link signed for one person and pointed at another is refused", async (t) => {
  const fetchMock = forbidOutsideCalls(t);
  const own = await createCustomer("own");
  const other = await createCustomer("other");
  const signature = createMyAccessToken(own)?.split(".")[1];

  const response = await post({
    card: `group:${randomUUID()}`,
    k: `${other}.${signature}`,
  });

  assert.equal(response.status, 404);
  assert.equal((await response.json()).errorCode, "not_found");
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("a card that is not on the person's own page sends nothing", async (t) => {
  const fetchMock = forbidOutsideCalls(t);
  const customerId = await createCustomer("stranger");

  // Card ids name a purchase: this one is somebody else's, or nobody's.
  const response = await post({
    card: `group:${randomUUID()}`,
    k: createMyAccessToken(customerId),
  });

  assert.equal(response.status, 409);
  assert.equal((await response.json()).errorCode, "not_needed");
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("an empty or oversized card id is refused", async (t) => {
  const fetchMock = forbidOutsideCalls(t);
  const token = createMyAccessToken(await createCustomer("sizes"));

  const empty = await post({ card: "  ", k: token });
  const oversized = await post({ card: `group:${"x".repeat(200)}`, k: token });

  assert.equal(empty.status, 404);
  assert.equal(oversized.status, 404);
  assert.equal(fetchMock.mock.callCount(), 0);
});
