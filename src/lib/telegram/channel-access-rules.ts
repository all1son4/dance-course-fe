import type { PurchaseAccess } from "@/db/telegram-access";
import type { PaymentRecordSnapshot } from "@/lib/payment-record";

import {
  getTelegramChannelAccessDurationMs,
  isChoreoChannelOfferId,
  isFirstTouchOfferId,
  isLifetimeChannelOfferId,
} from "./offer-access";

export const parseTimestamp = (value: string) => {
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : 0;
};

/** When the access ends: the stored end, or the join plus the offer's duration. */
export const getPurchaseAccessExpiresAt = ({
  access,
  purchase,
}: PurchaseAccess): Date | null => {
  if (access?.expiresAt) {
    return access.expiresAt;
  }

  const durationMs = getTelegramChannelAccessDurationMs(purchase.offerExternalId ?? "");

  return access?.startsAt && durationMs > 0
    ? new Date(access.startsAt.getTime() + durationMs)
    : null;
};

export const isIsoExpired = (value: string) => parseTimestamp(value) <= Date.now();

/**
 * Who gets an invite link at all. Deliberately wider than the timed set below:
 * lifetime offers are handed a link and never given an expiry.
 */
export const isOfferEligibleForTelegramAccessLink = (offerId: string) =>
  isChoreoChannelOfferId(offerId) ||
  isFirstTouchOfferId(offerId) ||
  isLifetimeChannelOfferId(offerId);

/** A purchase that gets the ordinary Telegram link: an eligible offer not handed out by hand. */
export const isStandardTelegramLinkPayment = (
  paymentRecord: Pick<PaymentRecordSnapshot, "access_workflow" | "offer_id">,
) =>
  paymentRecord.access_workflow.trim() !== "manual-admin" &&
  isOfferEligibleForTelegramAccessLink(paymentRecord.offer_id);

/**
 * Who gets an access window that can run out. Lifetime offers must stay out of
 * this list - it is what the revocation sweep keys off.
 */
export const isTimedAccessOfferId = (offerId: string) =>
  isChoreoChannelOfferId(offerId) || isFirstTouchOfferId(offerId);
