import { createHmac, scryptSync } from "node:crypto";

import { NextRequest } from "next/server";

import { areEqualInTimingSafeWay } from "@/lib/http-security";

/*
 * The admin session: one shared password, a stateless cookie `<expires>.<signature>`
 * for 30 days. The signature key is drawn from the password by scrypt, once per
 * server process, never the password itself: whoever got hold of a cookie would
 * otherwise test passwords against it offline at millions a second. Changing the
 * password signs everyone out.
 */

export const ADMIN_SESSION_COOKIE_NAME = "admin_invite_links_session";
export const ADMIN_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
/** Shorter than this, the pulse asks for a longer ADMIN_PASSWORD. */
export const ADMIN_PASSWORD_MIN_LENGTH = 16;

const SCRYPT_COST = { N: 2 ** 15, maxmem: 64 * 1024 * 1024, p: 1, r: 8 };
let derived: { key: Buffer; password: string } | null = null;

const getConfiguredPassword = () => process.env.ADMIN_PASSWORD?.trim() ?? "";

const getNowUnixSeconds = () => Math.floor(Date.now() / 1000);

const sessionKey = (password: string) => {
  if (derived?.password !== password) {
    derived = {
      key: scryptSync(password, "annastrok:admin-session:v1", 32, SCRYPT_COST),
      password,
    };
  }
  return derived.key;
};

const signSessionExpiry = (expiresAtUnix: number, password: string) =>
  createHmac("sha256", sessionKey(password))
    .update(`admin-session:${expiresAtUnix}`)
    .digest("base64url");

export const isAdminPasswordConfigured = () => Boolean(getConfiguredPassword());

export const isAdminPasswordShort = () => {
  const password = getConfiguredPassword();
  return Boolean(password) && password.length < ADMIN_PASSWORD_MIN_LENGTH;
};

export const isAdminPasswordValid = (candidatePassword: string) => {
  const configuredPassword = getConfiguredPassword();
  const normalizedCandidate = candidatePassword.trim();

  if (!configuredPassword || !normalizedCandidate) {
    return false;
  }

  return areEqualInTimingSafeWay(normalizedCandidate, configuredPassword);
};

export const createAdminSessionCookieValue = () => {
  const configuredPassword = getConfiguredPassword();

  if (!configuredPassword) {
    return "";
  }

  const expiresAtUnix = getNowUnixSeconds() + ADMIN_SESSION_TTL_SECONDS;

  return `${expiresAtUnix}.${signSessionExpiry(expiresAtUnix, configuredPassword)}`;
};

export const isAdminSessionCookieValid = (cookieValue: string) => {
  const configuredPassword = getConfiguredPassword();
  const normalizedCookieValue = cookieValue.trim();

  if (!configuredPassword || !normalizedCookieValue) {
    return false;
  }

  const [expiresAtUnixRaw, signature] = normalizedCookieValue.split(".", 2);
  const expiresAtUnix = Number.parseInt(expiresAtUnixRaw ?? "", 10);

  if (!Number.isFinite(expiresAtUnix) || expiresAtUnix <= getNowUnixSeconds()) {
    return false;
  }

  if (!signature) {
    return false;
  }

  return areEqualInTimingSafeWay(
    signature,
    signSessionExpiry(expiresAtUnix, configuredPassword),
  );
};

/** Reads only the headers: the body stays unread for the route. */
export const isAdminRequestAuthenticated = (request: Request) =>
  isAdminSessionCookieValid(
    new NextRequest(request.url, { headers: request.headers }).cookies.get(
      ADMIN_SESSION_COOKIE_NAME,
    )?.value ?? "",
  );
