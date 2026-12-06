import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { createSignupPreviewToken, isSignupPreviewTokenValid } from "./preview-token";

const withPassword = (password: string | undefined, run: () => void) => {
  const previous = process.env.ADMIN_PASSWORD;
  if (password === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = password;
  try {
    run();
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
  }
};

test("a preview link opens its own form for two hours", () => {
  withPassword("secret-for-tests", () => {
    const now = Date.UTC(2026, 10, 30, 12, 0, 0);
    const token = createSignupPreviewToken("impro-room", now);
    assert.ok(token);
    assert.equal(isSignupPreviewTokenValid("impro-room", token, now + 60_000), true);
    assert.equal(
      isSignupPreviewTokenValid("impro-room", token, now + 2 * 60 * 60_000 + 1000),
      false,
    );
    assert.equal(isSignupPreviewTokenValid("online-group-4", token, now), false);
    assert.equal(isSignupPreviewTokenValid("impro-room", `${token}x`, now), false);
    assert.equal(isSignupPreviewTokenValid("impro-room", "", now), false);
  });
});

test("a preview link cannot pass for an admin session and needs a configured password", () => {
  withPassword("secret-for-tests", () => {
    const token = createSignupPreviewToken("impro-room");
    // Same expiry, but the session signs only the number: the signatures differ.
    const [expires] = token.split(".");
    assert.equal(isSignupPreviewTokenValid("impro-room", `${expires}.`), false);
  });
  withPassword(undefined, () => {
    assert.equal(createSignupPreviewToken("impro-room"), "");
    assert.equal(isSignupPreviewTokenValid("impro-room", "1.abc"), false);
  });
});

test("a preview link is not signed with the admin password itself", () => {
  withPassword("secret-for-tests", () => {
    const now = Date.UTC(2026, 10, 30, 12, 0, 0);
    const [expires, signature] = createSignupPreviewToken("impro-room", now).split(".");
    const withPasswordAsKey = createHmac("sha256", "secret-for-tests")
      .update(`signup-preview:impro-room:${expires}`)
      .digest("base64url");
    assert.notEqual(signature, withPasswordAsKey);
  });
});

test("a new admin password retires the old preview links", () => {
  const now = Date.UTC(2026, 10, 30, 12, 0, 0);
  let token = "";
  withPassword("first-password", () => {
    token = createSignupPreviewToken("impro-room", now);
  });
  withPassword("second-password", () => {
    assert.equal(isSignupPreviewTokenValid("impro-room", token, now + 1000), false);
  });
});
