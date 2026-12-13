import type Stripe from "stripe";

import { isInspirationHubOfferId } from "@/constants/sellable-products";
import { readAccessInvitation } from "@/db/access-invitations";
import { findBuyerInstagramByPurchaseId } from "@/db/buyer-contacts";
import { getDatabase } from "@/db/client";
import { findPurchaseOutboxJobState } from "@/db/transactional-outbox";
import { readSettledInvitationId } from "@/lib/access-invitations/pay-metadata";
import { logSafeError } from "@/lib/safe-error-log";
import { hasClosedSalesAtFulfilment } from "@/lib/sales-availability";
import { sendTelegramMessage } from "@/lib/telegram/bot-api";
import {
  getTelegramAlertsBotToken,
  getTelegramAlertsChatId,
  isTelegramAlertsConfigured,
} from "@/lib/telegram/config";
import { isOnlineGroupAccessOfferId } from "@/lib/telegram/offer-access";
import {
  listOnlineGroupAccessStatesForPayment,
  type OnlineGroupAccessState,
} from "@/lib/telegram/online-group-access-records";
import { toUtcIso } from "@/lib/time";

import {
  buildPurchaseAlertReplyMarkup,
  buildPurchaseAlertText,
  isEmailDeliveryInFlight,
} from "../purchase-alert";
import type { StripePaymentWebhookResult } from "../sync";
import { shouldRunPurchaseSuccessSideEffects } from "./eligibility";
import { getPaidHubPeriodDays } from "./purchase-access";
import { shouldSendPurchaseSideEffectForEnvironment } from "./runtime";

/** How long the alert waits for the email's outcome after the payment. */
const ALERT_WAITS_FOR_EMAIL_MS = 30_000;

/** The alert holds back only for an unfinished email of a fresh payment. */
export const shouldAlertWaitForEmail = ({
  emailUnfinished,
  now = Date.now(),
  paidAtUnix,
}: {
  emailUnfinished: boolean;
  now?: number;
  paidAtUnix: number;
}) => emailUnfinished && now - paidAtUnix * 1000 < ALERT_WAITS_FOR_EMAIL_MS;

/** A sendMessage error carrying Telegram's own answer, not a lost connection. */
export const isTelegramRefusal = (error: unknown) =>
  error instanceof Error &&
  error.message.startsWith("telegram_api_failed:sendMessage:") &&
  !error.message.endsWith(":unknown_error");

export class TelegramAlertDeliveryUncertainError extends Error {
  readonly retryable = false;

  constructor() {
    super("telegram_delivery_uncertain_manual_review_required");
    this.name = "TelegramAlertDeliveryUncertainError";
  }
}

const getOnlineGroupAccessStatesForAlert = async ({
  offerId,
  paymentIntentId,
}: {
  offerId: string;
  paymentIntentId: string;
}): Promise<OnlineGroupAccessState[] | null | undefined> => {
  if (!isOnlineGroupAccessOfferId(offerId) && !isInspirationHubOfferId(offerId)) {
    return undefined;
  }

  try {
    return await listOnlineGroupAccessStatesForPayment(paymentIntentId);
  } catch (error) {
    logSafeError("Failed to load Online Group access states for purchase alert", error);

    return null;
  }
};

/** The buyer's Instagram known from earlier purchases, when this checkout did not ask. */
const getKnownInstagram = async (
  purchaseId: string | null,
  paymentRecord: StripePaymentWebhookResult["paymentRecord"],
) => {
  if (!purchaseId || paymentRecord.customer_instagram.trim()) return null;

  try {
    return await findBuyerInstagramByPurchaseId(getDatabase(), purchaseId);
  } catch (error) {
    logSafeError("Failed to load the buyer's Instagram for purchase alert", error);
    return null;
  }
};

/** The cohort of the invitation a pay-link payment pays for; a failed read only drops it. */
const getInvitationCohortTitle = async (invitationId: string) => {
  try {
    return (await readAccessInvitation(invitationId))?.cohortTitle ?? null;
  } catch (error) {
    logSafeError("Failed to load the paid invitation for purchase alert", error);
    return null;
  }
};

/** The reason a rejected access job gave up; null when it did not. */
const getRejectedAccessReason = async (purchaseId: string | null) => {
  if (!purchaseId) return null;

  try {
    const job = await findPurchaseOutboxJobState(purchaseId, "telegram_access_delivery");
    return job?.status === "dead_letter"
      ? job.lastErrorMessage || "причина не записана"
      : null;
  } catch (error) {
    logSafeError("Failed to load the access job for purchase alert", error);
    return "статус не удалось проверить";
  }
};

const buildAlertTextForPayment = async ({
  event,
  handledEvent,
  paymentIntentId,
  paymentRecord,
  purchaseId,
}: {
  event: Stripe.Event;
  handledEvent: StripePaymentWebhookResult;
  paymentIntentId: string;
  paymentRecord: StripePaymentWebhookResult["paymentRecord"];
  purchaseId: string | null;
}) => {
  // Both a PaymentIntent and a Checkout Session carry the checkout's metadata.
  const metadata =
    (event.data.object as { metadata?: Stripe.Metadata | null }).metadata ?? {};
  // A pay-link payment: no access of its own, and closed sales are its normal case.
  const invitationId = readSettledInvitationId(metadata);

  // Every read swallows its own failures, so none can reject the group.
  const [
    onlineGroupAccessStates,
    hasClosedSales,
    rejectedAccessReason,
    knownInstagram,
    invitationCohortTitle,
  ] = await Promise.all([
    invitationId
      ? null
      : getOnlineGroupAccessStatesForAlert({
          offerId: paymentRecord.offer_id,
          paymentIntentId,
        }),
    invitationId
      ? false
      : hasClosedSalesAtFulfilment(paymentRecord.product_id, paymentRecord.offer_id),
    getRejectedAccessReason(purchaseId),
    getKnownInstagram(purchaseId, paymentRecord),
    invitationId ? getInvitationCohortTitle(invitationId) : null,
  ]);

  return buildPurchaseAlertText({
    campaign: metadata.campaign?.trim() || null,
    paidHubPeriodDays: getPaidHubPeriodDays(metadata) ?? null,
    rejectedAccessReason,
    eventCreatedAtIso: toUtcIso(event.created * 1000),
    eventId: handledEvent.eventId,
    eventType: handledEvent.eventType,
    hasClosedSales,
    invitationPayment: invitationId ? { cohortTitle: invitationCohortTitle } : null,
    knownInstagram,
    onlineGroupAccessStates,
    paymentRecord,
    processedAtIso: toUtcIso(),
  });
};

export const deliverPurchaseAlertFromOutbox = async ({
  event,
  handledEvent,
  purchaseId = null,
}: {
  event: Stripe.Event;
  handledEvent: StripePaymentWebhookResult;
  purchaseId?: string | null;
}): Promise<{ externalMessageId?: string; skipped?: boolean }> => {
  if (
    !shouldRunPurchaseSuccessSideEffects(event) ||
    handledEvent.skipped ||
    handledEvent.paymentRecord.outcome !== "succeeded" ||
    !shouldSendPurchaseSideEffectForEnvironment(event)
  ) {
    return { skipped: true };
  }

  if (!isTelegramAlertsConfigured()) {
    throw new Error("telegram_alerts_not_configured");
  }

  const alertsChatId = getTelegramAlertsChatId();
  const alertsBotToken = getTelegramAlertsBotToken();

  if (!alertsChatId || !alertsBotToken) {
    throw new Error("telegram_alerts_not_configured");
  }

  const paymentIntentId = handledEvent.paymentRecord.payment_intent_id;

  // The alert renders the email/access outcome, so it waits for the email job while
  // the payment is fresh (the after-response passes retry it for about 45 s). After
  // that the sale is reported anyway, with the email shown as still on its way: a
  // stuck email must not hide the sale until the night.
  const emailRetrying =
    purchaseId !== null &&
    (await findPurchaseOutboxJobState(purchaseId, "purchase_success_email"))?.status ===
      "failed";
  const emailUnfinished =
    emailRetrying || isEmailDeliveryInFlight(handledEvent.paymentRecord);

  if (shouldAlertWaitForEmail({ emailUnfinished, paidAtUnix: event.created })) {
    throw new Error("purchase_alert_waiting_for_email_delivery");
  }

  const alertText = await buildAlertTextForPayment({
    event,
    handledEvent,
    paymentIntentId,
    paymentRecord: emailRetrying
      ? { ...handledEvent.paymentRecord, email_delivery_status: "pending" }
      : handledEvent.paymentRecord,
    purchaseId,
  });
  // Telegram Bot API has no idempotency key for sendMessage. The outbox owns the
  // durable deduplication and this adapter deliberately performs one provider attempt;
  // an uncertain response is dead-lettered for operator review instead of auto-sending
  // a possibly visible duplicate.
  let message: Awaited<ReturnType<typeof sendTelegramMessage>>;

  try {
    message = await sendTelegramMessage({
      botToken: alertsBotToken,
      chatId: alertsChatId,
      disableWebPagePreview: true,
      maxAttempts: 1,
      parseMode: "HTML",
      replyMarkup: buildPurchaseAlertReplyMarkup({
        isLiveMode: event.livemode,
        paymentIntentId,
      }),
      text: alertText,
    });
  } catch (error) {
    // Telegram's own refusal (a rate limit, a bad request) means nothing was posted,
    // so the outbox may try again; anything else may have posted it.
    if (isTelegramRefusal(error)) {
      throw error;
    }
    throw new TelegramAlertDeliveryUncertainError();
  }

  return { externalMessageId: String(message.message_id) };
};
