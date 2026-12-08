import assert from "node:assert/strict";
import test from "node:test";

import {
  createTelegramLoginNonce,
  readTelegramLoginClaims,
  verifyTelegramLoginNonce,
} from "./login";

process.env.TELEGRAM_LOGIN_NONCE_SECRET = "test-login-nonce-secret";

const session = {
  checkoutSessionId: "chk_login_nonce_test",
  slug: "rnw_login_nonce_test",
};

const verifyAfter = (nonce: string, hours: number, t: test.TestContext) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + hours * 60 * 60 * 1000 });
  try {
    return verifyTelegramLoginNonce({ ...session, nonce });
  } finally {
    t.mock.timers.reset();
  }
};

test("a login nonce survives a checkout tab left open for an hour", (t) => {
  const nonce = createTelegramLoginNonce(session);

  assert.equal(verifyAfter(nonce, 1, t), true);
});

test("a login nonce expires after a few hours", (t) => {
  const nonce = createTelegramLoginNonce(session);

  assert.equal(verifyAfter(nonce, 4, t), false);
});

test("a login nonce is bound to its checkout page", () => {
  const nonce = createTelegramLoginNonce(session);

  assert.equal(
    verifyTelegramLoginNonce({ ...session, checkoutSessionId: "chk_other", nonce }),
    false,
  );
});

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

test("a broken login token is the buyer's refusal, not a site failure", async () => {
  assert.equal(await readTelegramLoginClaims("a.b.c", "nonce"), null);
  assert.equal(await readTelegramLoginClaims("not-a-token", "nonce"), null);
});

test("Telegram's keys out of reach is a site failure and still throws", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  const token = `${part({ alg: "RS256", kid: "unreachable" })}.${part({ sub: "1" })}.sig`;

  await assert.rejects(
    readTelegramLoginClaims(token, "nonce"),
    /telegram_jwks_fetch_failed/u,
  );
});
