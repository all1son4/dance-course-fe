import { createHmac, scryptSync } from "node:crypto";

import { areEqualInTimingSafeWay } from "@/lib/http-security";

/*
 * «Предпросмотр» of a form that is not open yet. The admin session cookie lives
 * only under /admin, so the public page cannot see it; the admin hands out a short
 * signed link instead: `/signup/<slug>?preview=<expires>.<signature>`. The
 * signature covers the slug and the expiry.
 *
 * Unlike the session cookie, a preview link travels: it can be forwarded or end
 * up in a screenshot. Signed with the admin password itself, it would let whoever
 * holds it try passwords offline at millions a second. The key is therefore drawn
 * from the password by scrypt, once per server process: each guess then costs as
 * much work as that, which makes guessing hopeless for any decent password.
 */

export const SIGNUP_PREVIEW_TTL_SECONDS = 2 * 60 * 60;

const SCRYPT_COST = { N: 2 ** 15, maxmem: 64 * 1024 * 1024, p: 1, r: 8 };
let derived: { key: Buffer; password: string } | null = null;

const previewKey = () => {
  const password = process.env.ADMIN_PASSWORD?.trim() ?? "";
  if (!password) return null;
  if (derived?.password !== password) {
    derived = {
      key: scryptSync(password, "annastrok:signup-preview:v1", 32, SCRYPT_COST),
      password,
    };
  }
  return derived.key;
};

const sign = (slug: string, expiresAtUnix: number, key: Buffer) =>
  createHmac("sha256", key)
    .update(`signup-preview:${slug}:${expiresAtUnix}`)
    .digest("base64url");

export const createSignupPreviewToken = (slug: string, nowMs = Date.now()) => {
  const key = previewKey();
  if (!key) return "";
  const expiresAtUnix = Math.floor(nowMs / 1000) + SIGNUP_PREVIEW_TTL_SECONDS;
  return `${expiresAtUnix}.${sign(slug, expiresAtUnix, key)}`;
};

export const isSignupPreviewTokenValid = (
  slug: string,
  token: string | null | undefined,
  nowMs = Date.now(),
) => {
  if (!token) return false;
  const key = previewKey();
  if (!key) return false;
  const [expiresRaw, signature] = token.split(".", 2);
  const expiresAtUnix = Number.parseInt(expiresRaw ?? "", 10);
  if (!Number.isFinite(expiresAtUnix) || expiresAtUnix <= Math.floor(nowMs / 1000)) {
    return false;
  }
  if (!signature) return false;
  return areEqualInTimingSafeWay(signature, sign(slug, expiresAtUnix, key));
};
