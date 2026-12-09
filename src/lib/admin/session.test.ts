import assert from "node:assert/strict";
import test from "node:test";

import {
  ADMIN_SESSION_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionCookieValue,
  isAdminPasswordConfigured,
  isAdminPasswordValid,
  isAdminRequestAuthenticated,
  isAdminSessionCookieValid,
} from "./session";

const TEST_PASSWORD = "test-only-admin-password";

const withAdminPassword = (password: string | undefined, run: () => void) => {
  const previousPassword = process.env.ADMIN_PASSWORD;

  if (password === undefined) {
    delete process.env.ADMIN_PASSWORD;
  } else {
    process.env.ADMIN_PASSWORD = password;
  }

  try {
    run();
  } finally {
    if (previousPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = previousPassword;
    }
  }
};

test("admin auth fails closed when the shared password is absent", () => {
  withAdminPassword(undefined, () => {
    assert.equal(isAdminPasswordConfigured(), false);
    assert.equal(isAdminPasswordValid(TEST_PASSWORD), false);
    assert.equal(createAdminSessionCookieValue(), "");
    assert.equal(isAdminSessionCookieValid("123.signature"), false);
  });
});

test("current login accepts only the configured shared password", () => {
  withAdminPassword(` ${TEST_PASSWORD} `, () => {
    assert.equal(isAdminPasswordConfigured(), true);
    assert.equal(isAdminPasswordValid(TEST_PASSWORD), true);
    assert.equal(isAdminPasswordValid(` ${TEST_PASSWORD} `), true);
    assert.equal(isAdminPasswordValid("wrong-password"), false);
    assert.equal(isAdminPasswordValid(""), false);
  });
});

test("current cookie authenticates admin requests until its signed expiry", () => {
  withAdminPassword(TEST_PASSWORD, () => {
    const issuedAt = Math.floor(Date.now() / 1000);
    const cookieValue = createAdminSessionCookieValue();
    const [expiresAtRaw, signature] = cookieValue.split(".");
    const expiresAt = Number(expiresAtRaw);

    assert.ok(signature);
    assert.ok(expiresAt >= issuedAt + ADMIN_SESSION_TTL_SECONDS);
    assert.ok(expiresAt <= issuedAt + ADMIN_SESSION_TTL_SECONDS + 1);
    assert.equal(isAdminSessionCookieValid(cookieValue), true);

    const request = new Request("https://example.test/admin/api/sales", {
      headers: {
        cookie: `other=value; ${ADMIN_SESSION_COOKIE_NAME}=${cookieValue}`,
      },
    });

    assert.equal(isAdminRequestAuthenticated(request), true);
    assert.equal(
      isAdminRequestAuthenticated(new Request("https://example.test/admin/api/sales")),
      false,
    );
    assert.equal(isAdminSessionCookieValid(`${expiresAtRaw}.tampered`), false);
  });
});

test("expired cookies and shared-password rotation invalidate the current session", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-09T12:00:00Z") });

  withAdminPassword(TEST_PASSWORD, () => {
    const expiringValue = createAdminSessionCookieValue();
    t.mock.timers.tick(ADMIN_SESSION_TTL_SECONDS * 1000 - 1000);
    assert.equal(isAdminSessionCookieValid(expiringValue), true);
    t.mock.timers.tick(2000);
    assert.equal(isAdminSessionCookieValid(expiringValue), false);

    const cookieValue = createAdminSessionCookieValue();

    process.env.ADMIN_PASSWORD = "rotated-test-only-password";
    assert.equal(isAdminSessionCookieValid(cookieValue), false);
  });
});
