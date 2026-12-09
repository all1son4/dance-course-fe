import assert from "node:assert/strict";
import test from "node:test";

/*
 * Nobody is meant to write to the bot: it works as the chats' administrator.
 * A private message, a command included, is acknowledged and gets no reply.
 */

process.env.TELEGRAM_BOT_TOKEN = "webhook-route-test-token";
delete process.env.TELEGRAM_WEBHOOK_SECRET;

const privateMessage = (text: string) =>
  new Request("https://example.test/api/telegram/webhook", {
    body: JSON.stringify({
      message: {
        chat: { id: 4242, type: "private" },
        from: { id: 4242, language_code: "ru", username: "someone" },
        text,
      },
      update_id: 1,
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

for (const text of ["/start", "/start tga_token", "/my_lessons", "/help", "hello"]) {
  test(`a private «${text}» is acknowledged without a reply`, async (t) => {
    const fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("the bot must not call Telegram");
    });
    const { POST } = await import("./route");

    const response = await POST(privateMessage(text));

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(fetchMock.mock.callCount(), 0);
  });
}
