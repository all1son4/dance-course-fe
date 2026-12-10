import assert from "node:assert/strict";
import test from "node:test";

/*
 * Audit 2026-12-08, section 5: a request without Telegram's secret header must stop
 * at the door. Nothing behind it runs: no Telegram call, no database.
 */

const SECRET = "webhook-secret-test-value";

process.env.TELEGRAM_BOT_TOKEN = "webhook-route-test-token";
process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;

const env = process.env as Record<string, string | undefined>;

const update = (secret?: string) =>
  new Request("https://example.test/api/telegram/webhook", {
    body: JSON.stringify({
      message: {
        chat: { id: -1001, title: "Group", type: "supergroup" },
        from: { id: 4242, username: "someone" },
        text: "/register_chat",
      },
      update_id: 1,
    }),
    headers: {
      "content-type": "application/json",
      ...(secret === undefined ? {} : { "x-telegram-bot-api-secret-token": secret }),
    },
    method: "POST",
  });

const forbidTelegram = (t: test.TestContext) =>
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("a refused update must not reach Telegram");
  });

for (const [name, secret] of [
  ["a wrong secret", "not-the-secret"],
  ["no secret header", undefined],
  ["an empty secret header", ""],
] as const) {
  test(`${name} is refused with 401 before anything runs`, async (t) => {
    const fetchMock = forbidTelegram(t);
    const { POST } = await import("./route");

    const response = await POST(update(secret));

    assert.equal(response.status, 401);
    assert.equal((await response.json()).errorCode, "invalid_webhook_secret");
    assert.equal(fetchMock.mock.callCount(), 0);
  });
}

test("production without a configured secret refuses every update", async (t) => {
  const fetchMock = forbidTelegram(t);
  const previousNodeEnv = env.NODE_ENV;
  env.NODE_ENV = "production";
  delete env.TELEGRAM_WEBHOOK_SECRET;
  t.mock.method(console, "error", () => undefined);
  t.after(() => {
    env.NODE_ENV = previousNodeEnv;
    env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  });
  const { POST } = await import("./route");

  const response = await POST(update(SECRET));

  assert.equal(response.status, 500);
  assert.equal((await response.json()).errorCode, "missing_webhook_secret");
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("the right secret lets a private message through to the usual silent 200", async (t) => {
  const fetchMock = forbidTelegram(t);
  const { POST } = await import("./route");

  const response = await POST(
    new Request("https://example.test/api/telegram/webhook", {
      body: JSON.stringify({
        message: { chat: { id: 4242, type: "private" }, from: { id: 4242 }, text: "hi" },
        update_id: 2,
      }),
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": SECRET,
      },
      method: "POST",
    }),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(fetchMock.mock.callCount(), 0);
});
