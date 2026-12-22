import { randomBytes } from "node:crypto";

import type { PurchaseAccess } from "@/db/telegram-access";
import { recordChannelInviteUnlessLive } from "@/db/telegram-access-token-records";
import { logSafeError } from "@/lib/safe-error-log";
import { toUtcIso } from "@/lib/time";

import {
  findLatestTelegramAccessTokenRecordByPaymentIntentId,
  findPurchaseAccess,
  findTelegramAccessTokenRecordByTokenHash,
  persistTelegramPaymentAccess,
  upsertTelegramAccessTokenRecord,
} from "./access-persistence";
import { hashAccessToken } from "./access-records";
import { createTelegramChatInviteLink, revokeTelegramChatInviteLink } from "./bot-api";
import {
  getPurchaseAccessExpiresAt,
  isIsoExpired,
  isOfferEligibleForTelegramAccessLink,
  isTimedAccessOfferId,
  parseTimestamp,
} from "./channel-access-rules";
import { getTelegramChannelTargetByOfferId } from "./config";
import { parsePositiveEnvNumber } from "./offer-access";

type TelegramAccessUnavailableReason =
  | "access_window_expired"
  | "already_activated"
  | "channel_not_configured"
  | "not_succeeded_payment"
  | "offer_not_supported"
  | "telegram_api_failed";

type TelegramAccessLinkResult =
  | {
      accessUrl: string;
      status: "ready";
      tokenExpiresAt: string;
      tokenId: string;
    }
  | {
      accessUrl: null;
      reason: TelegramAccessUnavailableReason;
      status: "not_available";
      tokenExpiresAt: null;
      tokenId: null;
    };

type TelegramReadyLink = {
  accessUrl: string;
  chatId: string;
  tokenExpiresAt: string;
  tokenId: string;
};

type TelegramAccessTokenRecord = NonNullable<
  Awaited<ReturnType<typeof findLatestTelegramAccessTokenRecordByPaymentIntentId>>
>;

type TelegramAccessLinkContext = {
  /** null: the access has no end, or its window starts with the join. */
  accessExpiresAt: Date | null;
  normalizedChatId: string;
};

const DEFAULT_TELEGRAM_ACCESS_LINK_TTL_DAYS = 30;
const pendingTelegramAccessLinkEnsures = new Map<
  string,
  Promise<TelegramAccessLinkResult>
>();

const getReadyTelegramAccessLinkResult = ({
  accessUrl,
  tokenExpiresAt,
  tokenId,
}: TelegramReadyLink): TelegramAccessLinkResult => ({
  accessUrl,
  status: "ready",
  tokenExpiresAt,
  tokenId,
});

const getUnavailableTelegramAccessLinkResult = (
  reason: TelegramAccessUnavailableReason,
): TelegramAccessLinkResult => ({
  accessUrl: null,
  reason,
  status: "not_available",
  tokenExpiresAt: null,
  tokenId: null,
});

const getTelegramAccessLinkTtlDays = () =>
  parsePositiveEnvNumber("TELEGRAM_ACCESS_LINK_TTL_DAYS") ??
  DEFAULT_TELEGRAM_ACCESS_LINK_TTL_DAYS;

const getTelegramAccessLinkTtlMs = () =>
  getTelegramAccessLinkTtlDays() * 24 * 60 * 60 * 1000;

const createTelegramTokenId = () => `tgi_${randomBytes(8).toString("hex")}`;

const getUnixSeconds = (value: string) => Math.floor(parseTimestamp(value) / 1000);

const markTokenAsExpired = async ({
  tokenRecord,
}: {
  tokenRecord: Awaited<ReturnType<typeof findTelegramAccessTokenRecordByTokenHash>>;
}) => {
  if (!tokenRecord || tokenRecord.status === "expired") {
    return;
  }

  await upsertTelegramAccessTokenRecord({
    ...tokenRecord,
    last_error: "",
    status: "expired",
  });
};

const prepareTelegramAccessLink = (
  purchaseAccess: PurchaseAccess,
):
  | {
      context: TelegramAccessLinkContext;
      unavailableResult: null;
    }
  | {
      context: null;
      unavailableResult: TelegramAccessLinkResult;
    } => {
  const { lessonLanguage, offerExternalId, outcome } = purchaseAccess.purchase;
  const offerId = offerExternalId ?? "";

  if (!isOfferEligibleForTelegramAccessLink(offerId)) {
    return {
      context: null,
      unavailableResult: getUnavailableTelegramAccessLinkResult("offer_not_supported"),
    };
  }

  if (outcome !== "succeeded") {
    return {
      context: null,
      unavailableResult: getUnavailableTelegramAccessLinkResult("not_succeeded_payment"),
    };
  }

  const channelTarget = getTelegramChannelTargetByOfferId({ lessonLanguage, offerId });

  if (!channelTarget) {
    return {
      context: null,
      unavailableResult: getUnavailableTelegramAccessLinkResult("channel_not_configured"),
    };
  }

  return {
    context: {
      accessExpiresAt: isTimedAccessOfferId(offerId)
        ? getPurchaseAccessExpiresAt(purchaseAccess)
        : null,
      normalizedChatId: channelTarget.chatId.trim(),
    },
    unavailableResult: null,
  };
};

// No copy of the link is kept in memory: after the join (handled by the webhook,
// maybe on another instance) the database answers «already activated».
const resolveExpiredAccessWindow = async ({
  context,
  purchaseAccess,
}: {
  context: TelegramAccessLinkContext;
  purchaseAccess: PurchaseAccess;
}): Promise<TelegramAccessLinkResult | null> => {
  const now = new Date();

  if (context.accessExpiresAt && context.accessExpiresAt <= now) {
    await persistTelegramPaymentAccess({
      patch: {
        revokedAt: now,
        status: "expired",
        telegramChatId: context.normalizedChatId,
        updatedAt: now,
      },
      purchaseAccess,
    });

    return getUnavailableTelegramAccessLinkResult("access_window_expired");
  }

  return null;
};

const canReuseTelegramInvite = ({
  isCurrentTokenForTargetChat,
  isIssuedTokenExpired,
  tokenRecord,
}: {
  isCurrentTokenForTargetChat: boolean;
  isIssuedTokenExpired: boolean;
  tokenRecord: TelegramAccessTokenRecord;
}) =>
  tokenRecord.status === "issued" &&
  isCurrentTokenForTargetChat &&
  Boolean(tokenRecord.token_value) &&
  !isIssuedTokenExpired;

const shouldRevokeTelegramInvite = ({
  isCurrentTokenForTargetChat,
  isIssuedTokenExpired,
  tokenRecord,
}: {
  isCurrentTokenForTargetChat: boolean;
  isIssuedTokenExpired: boolean;
  tokenRecord: TelegramAccessTokenRecord;
}) =>
  tokenRecord.status === "issued" &&
  !isIssuedTokenExpired &&
  !isCurrentTokenForTargetChat;

const isActivatedTelegramInvite = ({
  isCurrentTokenForTargetChat,
  tokenRecord,
}: {
  isCurrentTokenForTargetChat: boolean;
  tokenRecord: TelegramAccessTokenRecord;
}) => tokenRecord.status === "used" && isCurrentTokenForTargetChat;

const resolveCurrentTelegramInvite = async ({
  normalizedChatId,
  paymentIntentId,
}: {
  normalizedChatId: string;
  paymentIntentId: string;
}): Promise<{
  currentTokenRecord: TelegramAccessTokenRecord | null;
  resolvedResult: TelegramAccessLinkResult | null;
}> => {
  // Issued links are single-use: only an unexpired link for the same chat can
  // be reused; all other states must be persisted before a replacement is made.
  const currentTokenRecord =
    await findLatestTelegramAccessTokenRecordByPaymentIntentId(paymentIntentId);
  const isCurrentTokenForTargetChat =
    currentTokenRecord?.link_kind === "channel_invite" &&
    currentTokenRecord.chat_id.trim() === normalizedChatId;
  const isIssuedTokenExpired =
    currentTokenRecord?.status === "issued" &&
    isIsoExpired(currentTokenRecord.expires_at);

  if (
    currentTokenRecord &&
    canReuseTelegramInvite({
      isCurrentTokenForTargetChat,
      isIssuedTokenExpired,
      tokenRecord: currentTokenRecord,
    })
  ) {
    return {
      currentTokenRecord,
      resolvedResult: getReadyTelegramAccessLinkResult({
        accessUrl: currentTokenRecord.token_value,
        chatId: normalizedChatId,
        tokenExpiresAt: currentTokenRecord.expires_at,
        tokenId: currentTokenRecord.token_id,
      }),
    };
  }

  if (currentTokenRecord && isIssuedTokenExpired) {
    await markTokenAsExpired({
      tokenRecord: currentTokenRecord,
    });
  }

  if (
    currentTokenRecord &&
    shouldRevokeTelegramInvite({
      isCurrentTokenForTargetChat,
      isIssuedTokenExpired,
      tokenRecord: currentTokenRecord,
    })
  ) {
    await upsertTelegramAccessTokenRecord({
      ...currentTokenRecord,
      last_error: "",
      status: "revoked",
    });
  }

  if (
    currentTokenRecord &&
    isActivatedTelegramInvite({
      isCurrentTokenForTargetChat,
      tokenRecord: currentTokenRecord,
    })
  ) {
    return {
      currentTokenRecord,
      resolvedResult: getUnavailableTelegramAccessLinkResult("already_activated"),
    };
  }

  return {
    currentTokenRecord,
    resolvedResult: null,
  };
};

const persistTelegramAccessLinkFailure = async ({
  createdAt,
  error,
  normalizedChatId,
  purchaseAccess,
}: {
  createdAt: Date;
  error: unknown;
  normalizedChatId: string;
  purchaseAccess: PurchaseAccess;
}): Promise<TelegramAccessLinkResult> => {
  logSafeError("Failed to create Telegram invite link", error);

  try {
    await persistTelegramPaymentAccess({
      patch: {
        status: "link_failed",
        telegramChatId: normalizedChatId,
        updatedAt: createdAt,
      },
      purchaseAccess,
    });
  } catch (statusError) {
    logSafeError("Failed to persist Telegram link failure status", statusError);
  }

  return getUnavailableTelegramAccessLinkResult("telegram_api_failed");
};

const createTelegramAccessLink = async ({
  context,
  currentTokenRecord,
  purchaseAccess,
}: {
  context: TelegramAccessLinkContext;
  currentTokenRecord: TelegramAccessTokenRecord | null;
  purchaseAccess: PurchaseAccess;
}): Promise<TelegramAccessLinkResult> => {
  const { access, purchase } = purchaseAccess;
  const tokenId = createTelegramTokenId();
  const createdAt = new Date();
  const linkExpiresAt = toUtcIso(createdAt.getTime() + getTelegramAccessLinkTtlMs());

  try {
    const inviteLink = await createTelegramChatInviteLink({
      chatId: context.normalizedChatId,
      expireDateUnix: getUnixSeconds(linkExpiresAt),
      memberLimit: 1,
      name: tokenId,
    });

    if (currentTokenRecord && currentTokenRecord.status === "issued") {
      await upsertTelegramAccessTokenRecord({
        ...currentTokenRecord,
        status: "revoked",
      });
    }

    const recorded = await recordChannelInviteUnlessLive({
      access_expires_at: context.accessExpiresAt?.toISOString() ?? "",
      chat_id: context.normalizedChatId,
      created_at: toUtcIso(createdAt),
      customer_email: purchase.customerEmailSnapshot ?? "",
      expires_at: linkExpiresAt,
      last_error: "",
      link_kind: "channel_invite",
      offer_id: purchase.offerExternalId ?? "",
      payment_intent_id: purchase.paymentIntentId,
      product_id: purchase.productExternalId ?? "",
      status: "issued",
      telegram_user_id: "",
      telegram_username: "",
      token_hash: hashAccessToken(inviteLink.invite_link),
      token_id: tokenId,
      token_value: inviteLink.invite_link,
      used_at: "",
    });

    if (recorded.status === "already_live") {
      // Another instance answered the same payment a moment earlier: its link is
      // the buyer's, ours is closed so only one can ever let someone in.
      await revokeTelegramChatInviteLink({
        chatId: context.normalizedChatId,
        inviteLink: inviteLink.invite_link,
      }).catch((error: unknown) =>
        logSafeError("Failed to revoke a duplicate Telegram invite link", error),
      );

      return getReadyTelegramAccessLinkResult({
        accessUrl: recorded.tokenValue,
        chatId: context.normalizedChatId,
        tokenExpiresAt: recorded.expiresAt,
        tokenId: recorded.tokenId,
      });
    }

    await persistTelegramPaymentAccess({
      patch: {
        currentTokenId: tokenId,
        expiresAt: context.accessExpiresAt,
        revokedAt: null,
        startsAt: access?.startsAt ?? null,
        status: "token_issued",
        telegramChatId: context.normalizedChatId,
        updatedAt: createdAt,
      },
      purchaseAccess,
    });

    return getReadyTelegramAccessLinkResult({
      accessUrl: inviteLink.invite_link,
      chatId: context.normalizedChatId,
      tokenExpiresAt: linkExpiresAt,
      tokenId,
    });
  } catch (error) {
    return persistTelegramAccessLinkFailure({
      createdAt,
      error,
      normalizedChatId: context.normalizedChatId,
      purchaseAccess,
    });
  }
};

const ensureTelegramAccessLinkForPaymentInternal = async (
  paymentIntentId: string,
): Promise<TelegramAccessLinkResult> => {
  const purchaseAccess = await findPurchaseAccess(paymentIntentId);

  if (!purchaseAccess) {
    return getUnavailableTelegramAccessLinkResult("not_succeeded_payment");
  }

  const { context, unavailableResult } = prepareTelegramAccessLink(purchaseAccess);

  if (unavailableResult) {
    return unavailableResult;
  }

  const earlyResult = await resolveExpiredAccessWindow({ context, purchaseAccess });

  if (earlyResult) {
    return earlyResult;
  }

  const { currentTokenRecord, resolvedResult } = await resolveCurrentTelegramInvite({
    normalizedChatId: context.normalizedChatId,
    paymentIntentId,
  });

  if (resolvedResult) {
    return resolvedResult;
  }

  return createTelegramAccessLink({ context, currentTokenRecord, purchaseAccess });
};

export const ensureTelegramAccessLinkForPayment = (
  paymentIntentId: string,
): Promise<TelegramAccessLinkResult> => {
  const pendingEnsure = pendingTelegramAccessLinkEnsures.get(paymentIntentId);

  if (pendingEnsure) {
    return pendingEnsure;
  }

  // The success page and the webhook ask for the same payment almost at once: on
  // one instance they share the answer in flight; across instances the database
  // keeps one live link (recordChannelInviteUnlessLive).
  const ensurePromise = ensureTelegramAccessLinkForPaymentInternal(
    paymentIntentId,
  ).finally(() => {
    pendingTelegramAccessLinkEnsures.delete(paymentIntentId);
  });

  pendingTelegramAccessLinkEnsures.set(paymentIntentId, ensurePromise);

  return ensurePromise;
};
