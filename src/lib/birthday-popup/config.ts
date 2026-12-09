/**
 * Everything the birthday campaign can be tuned by: what it points at, how long
 * it waits, how often it may come back. Behaviour lives in the neighbouring
 * modules - this file is the dial board.
 */

import { BIRTHDAY_DROP_OFFER_ID } from "@/constants/sellable-products";
import { HOUR_MS } from "@/lib/time";

export const BIRTHDAY_POPUP_STORAGE_KEY = "birthday-popup:v1";
export const BIRTHDAY_POPUP_UPDATED_EVENT = "birthday-popup-updated";

/**
 * Master switch. Off, the campaign is retired in a single deploy: the popup
 * never appears and the drop page answers 404. The product itself stays in the
 * catalogue for its buyers. The locale layout mounts the popup and ships its
 * messages only while this is on. The card on /online and the sitemap entry
 * were removed on 2026-12-09; bring them back from git history with the flag.
 */
export const BIRTHDAY_CAMPAIGN_ENABLED = false;

/** Where the call to action sends the visitor. */
export const BIRTHDAY_POPUP_CTA_HREF = "/online/birthday-drop";

/** Route part of the link, used to keep the popup off its own destination. */
export const BIRTHDAY_POPUP_CTA_PATHNAME = "/online/birthday-drop";

/** Offers that count as "this campaign was bought". */
const BIRTHDAY_OFFER_IDS: readonly string[] = [BIRTHDAY_DROP_OFFER_ID];

/** Seconds on the site before the popup is allowed to appear. */
export const BIRTHDAY_POPUP_DWELL_MS = 2_500;

/** Extra beat after the consent banner leaves the corner, so nothing jumps. */
export const BIRTHDAY_POPUP_CONSENT_SETTLE_MS = 1_500;

/**
 * How long it keeps quiet after an explicit reaction: closing it, opening the
 * offer or starting a checkout. Nothing else pauses the popup - a visitor who
 * simply left it alone gets it again on the next page load, because ignoring it
 * carries no decision.
 */
export const REACTED_COOLDOWN_MS = 4 * HOUR_MS;

/**
 * Not a cadence rule but a guard for one page view: it keeps the card from
 * reappearing while the visitor moves between routes without reloading. Reset on
 * every page load, so a refresh brings the popup back.
 */
export const BIRTHDAY_POPUP_SAME_VIEW_GAP_MS = 30 * 60_000;

/** Campaign lifetime, counted from the first time the popup was shown. */
export const MAX_CAMPAIGN_DAYS = 21;

export const isBirthdayOfferId = (offerId: string) =>
  BIRTHDAY_OFFER_IDS.includes(offerId);
