import { createHmac, timingSafeEqual } from "node:crypto";

import { getAccessLinkSecret } from "@/lib/my-access/link";
import { normalizedSiteUrl } from "@/lib/seo";
import { isUuid } from "@/lib/uuid";

/*
 * The pay link of an invitation (owner, 2026-12-13): the checkout for that one
 * invitation, signed and stored nowhere, like the invitation page link. It has no
 * date of its own: it works while the invitation says «Оплатит позже» and is not
 * revoked, so changing the mark or revoking is what closes it.
 */

const TOKEN_PURPOSE = "invitation-payment:v1";

const sign = (secret: string, purchaseId: string) =>
  createHmac("sha256", secret)
    .update(`${TOKEN_PURPOSE}:${purchaseId}`)
    .digest("base64url");

export const createInvitationPayToken = (purchaseId: string): string | null => {
  const secret = getAccessLinkSecret();
  const id = purchaseId.trim().toLowerCase();

  if (!secret || !isUuid(id)) return null;

  return `${id}.${sign(secret, id)}`;
};

/** The invitation a pay token names; null for anything not signed by the site. */
export const verifyInvitationPayToken = (
  token: string | null | undefined,
): string | null => {
  const secret = getAccessLinkSecret();
  const [id = "", signature = "", ...rest] = (token ?? "").trim().split(".");

  if (!secret || rest.length > 0 || !isUuid(id) || !signature) return null;

  const expected = Buffer.from(sign(secret, id));
  const received = Buffer.from(signature);

  return expected.length === received.length && timingSafeEqual(expected, received)
    ? id
    : null;
};

/** The pay link for the admin journal, in the invitation's language; null without a secret. */
export const buildInvitationPayUrl = (
  purchaseId: string,
  locale: string | null | undefined,
): string | null => {
  const token = createInvitationPayToken(purchaseId);
  if (!token) return null;

  const localeSegment =
    locale === "ru" || locale === "en" || locale === "pl" ? `/${locale}` : "";
  return `${normalizedSiteUrl}${localeSegment}/payment?invitation=${token}`;
};
