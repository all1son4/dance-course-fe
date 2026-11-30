import { createHmac } from "node:crypto";

import { areEqualInTimingSafeWay } from "@/lib/http-security";

/*
 * «Предпросмотр» of a form that is not open yet. The admin session cookie lives
 * only under /admin, so the public page cannot see it; the admin hands out a short
 * signed link instead: `/signup/<slug>?preview=<expires>.<signature>`. The
 * signature covers the slug and the expiry, keyed by the admin password like the
 * session, with its own prefix so neither can stand in for the other.
 */

export const SIGNUP_PREVIEW_TTL_SECONDS = 2 * 60 * 60;

const secret = () => process.env.ADMIN_PASSWORD?.trim() ?? "";

const sign = (slug: string, expiresAtUnix: number, key: string) =>
  createHmac("sha256", key)
    .update(`signup-preview:${slug}:${expiresAtUnix}`)
    .digest("base64url");

export const createSignupPreviewToken = (slug: string, nowMs = Date.now()) => {
  const key = secret();
  if (!key) return "";
  const expiresAtUnix = Math.floor(nowMs / 1000) + SIGNUP_PREVIEW_TTL_SECONDS;
  return `${expiresAtUnix}.${sign(slug, expiresAtUnix, key)}`;
};

export const isSignupPreviewTokenValid = (
  slug: string,
  token: string | null | undefined,
  nowMs = Date.now(),
) => {
  const key = secret();
  if (!key || !token) return false;
  const [expiresRaw, signature] = token.split(".", 2);
  const expiresAtUnix = Number.parseInt(expiresRaw ?? "", 10);
  if (!Number.isFinite(expiresAtUnix) || expiresAtUnix <= Math.floor(nowMs / 1000)) {
    return false;
  }
  if (!signature) return false;
  return areEqualInTimingSafeWay(signature, sign(slug, expiresAtUnix, key));
};
