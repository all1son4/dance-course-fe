import type { SignupFormPlace } from "@/db/schema";

import type { SignupRoundState } from "./form-state";

/*
 * One rule for the button a card shows (owner, 2026-11-29):
 * - a product card: «Купить» while its sales are open; when they are closed and
 *   the product's sign-up form is open, «Записаться»; otherwise no button (the
 *   page's own «Продажи недоступны» notice speaks for it);
 * - an offline card: «Записаться» while its form is open; a published form that
 *   is closed shows an inactive «Запись закрыта», one with every seat paid an
 *   inactive «Мест нет»; with no site form the card keeps its old link (the
 *   Google form), or has no button.
 * When the forms cannot be read, a card falls back to no sign-up button rather
 * than to an old link that the site form may have replaced.
 */

/** Where a card's sign-up button leads, and the form's round now. */
export type SignupLink = { href: string; state: "closed" | "full" | "open" };

export type PublicSignupLinks = {
  available: boolean;
  byPlace: Partial<Record<SignupFormPlace, SignupLink>>;
  /** By the product's public id. */
  byProduct: Record<string, SignupLink>;
};

export const toPublicSignupLinks = (
  forms: Array<{
    place: SignupFormPlace | null;
    productExternalId: string | null;
    slug: string;
    state: SignupRoundState;
  }>,
): PublicSignupLinks => {
  const links: PublicSignupLinks = { available: true, byPlace: {}, byProduct: {} };
  for (const form of forms) {
    if (form.state === "draft") continue;
    const link = { href: `/signup/${form.slug}`, state: form.state };
    if (form.productExternalId) links.byProduct[form.productExternalId] = link;
    if (form.place) links.byPlace[form.place] = link;
  }
  return links;
};

export type CardAction =
  | { kind: "buy" }
  | { kind: "signup"; href: string }
  | { kind: "signup-closed" }
  | { kind: "signup-full" }
  | { kind: "link"; href: string }
  | { kind: "none" };

const NONE: CardAction = { kind: "none" };

export const resolveProductCardAction = ({
  offerId,
  saleState,
  signup,
}: {
  /** The tariff's public id: the form then does not ask it again. */
  offerId?: string;
  saleState: "closed" | "open" | "unavailable";
  signup: SignupLink | undefined;
}): CardAction => {
  if (saleState === "open") return { kind: "buy" };
  if (signup?.state !== "open") return NONE;
  return {
    href: offerId ? `${signup.href}?offer=${encodeURIComponent(offerId)}` : signup.href,
    kind: "signup",
  };
};

export const resolveOfflineCardAction = ({
  fallbackHref,
  links,
  place,
}: {
  /** The card's link before site forms (a Google form), if it still has one. */
  fallbackHref?: string;
  links: PublicSignupLinks;
  place: SignupFormPlace;
}): CardAction => {
  if (!links.available) return NONE;
  const signup = links.byPlace[place];
  if (signup?.state === "open") return { href: signup.href, kind: "signup" };
  if (signup?.state === "full") return { kind: "signup-full" };
  if (signup) return { kind: "signup-closed" };
  return fallbackHref ? { href: fallbackHref, kind: "link" } : NONE;
};
