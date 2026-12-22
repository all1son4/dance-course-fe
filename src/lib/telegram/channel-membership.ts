import type { PurchaseAccess } from "@/db/telegram-access";
import { logSafeError } from "@/lib/safe-error-log";
import { toUtcIso } from "@/lib/time";

import {
  claimTelegramAccessTokenRecord,
  findLatestTelegramAccessTokenRecordByPaymentIntentId,
  findPurchaseAccess,
  findTelegramAccessTokenRecordByTokenHash,
  findTelegramUserBindingByPaymentIntentId,
  findTelegramUserBindingsByTelegramUserIdAndChatId,
  persistTelegramPaymentAccess,
  upsertTelegramAccessTokenRecord,
  upsertTelegramUserBindingRecord,
} from "./access-persistence";
import { hashAccessToken } from "./access-records";
import {
  kickUnexpectedMember,
  revokeTelegramChatInviteLink,
  shouldIgnoreKickFailure,
} from "./bot-api";
import {
  getPurchaseAccessExpiresAt,
  isOfferEligibleForTelegramAccessLink,
  isTimedAccessOfferId,
} from "./channel-access-rules";

type SyncTelegramChannelMembershipResult = {
  handled: boolean;
  reason?: string;
};

type TelegramAccessTokenRecord = NonNullable<
  Awaited<ReturnType<typeof findLatestTelegramAccessTokenRecordByPaymentIntentId>>
>;

type TelegramUserBindingRecord = NonNullable<
  Awaited<ReturnType<typeof findTelegramUserBindingByPaymentIntentId>>
>;

type TelegramMembershipIdentity = {
  normalizedChatId: string;
  normalizedUserId: string;
  normalizedUsername: string;
  now: Date;
};

type TelegramJoinAccessContext = {
  /** null: this access has no end. */
  accessExpiresAt: Date | null;
  existingBinding: TelegramUserBindingRecord | null;
  hasTimedAccess: boolean;
  /** With the access window the join has just started. */
  purchaseAccess: PurchaseAccess;
};

const startTimedAccessWindowOnJoin = async (
  purchaseAccess: PurchaseAccess,
  now: Date,
): Promise<PurchaseAccess> => {
  if (purchaseAccess.access?.expiresAt) {
    return purchaseAccess;
  }

  // Choreo channel access starts when the buyer actually joins, not when they pay.
  // That keeps the purchased access window fair if they open the invite later.
  const startedAccess = purchaseAccess.access?.startsAt
    ? purchaseAccess
    : await persistTelegramPaymentAccess({
        patch: { startsAt: now, updatedAt: now },
        purchaseAccess,
      });
  const expiresAt = getPurchaseAccessExpiresAt(startedAccess);

  if (!expiresAt || startedAccess.access?.expiresAt) {
    return startedAccess;
  }

  return persistTelegramPaymentAccess({
    patch: { expiresAt, updatedAt: now },
    purchaseAccess: startedAccess,
  });
};

const syncTelegramMemberLeft = async ({
  normalizedChatId,
  normalizedUserId,
  now,
}: Pick<
  TelegramMembershipIdentity,
  "normalizedChatId" | "normalizedUserId" | "now"
>): Promise<SyncTelegramChannelMembershipResult> => {
  const relatedBindings = await findTelegramUserBindingsByTelegramUserIdAndChatId({
    chatId: normalizedChatId,
    telegramUserId: normalizedUserId,
  });
  const activeBindings = relatedBindings.filter((binding) => binding.status === "active");

  if (activeBindings.length === 0) {
    return {
      handled: false,
      reason: "no_active_bindings",
    };
  }

  for (const binding of activeBindings) {
    await upsertTelegramUserBindingRecord({
      ...binding,
      last_seen_at: toUtcIso(now),
      revoked_at: toUtcIso(now),
      revoked_reason: "left_channel",
      status: "left",
    });

    const purchaseAccess = await findPurchaseAccess(binding.payment_intent_id);

    if (!purchaseAccess) {
      continue;
    }

    await persistTelegramPaymentAccess({
      patch: {
        revokedAt: now,
        status: "left_channel",
        updatedAt: now,
      },
      purchaseAccess,
    });
  }

  return {
    handled: true,
  };
};

const resolveTelegramJoinRecords = async ({
  normalizedInviteLink,
}: {
  normalizedInviteLink: string;
}): Promise<
  | {
      purchaseAccess: null;
      resolvedResult: SyncTelegramChannelMembershipResult;
      tokenRecord: null;
    }
  | {
      purchaseAccess: PurchaseAccess;
      resolvedResult: null;
      tokenRecord: TelegramAccessTokenRecord;
    }
> => {
  // By hash: the clear link is erased once the token is used or expires.
  const tokenRecord = await findTelegramAccessTokenRecordByTokenHash(
    hashAccessToken(normalizedInviteLink),
  );

  if (!tokenRecord || tokenRecord.link_kind !== "channel_invite") {
    return {
      purchaseAccess: null,
      resolvedResult: {
        handled: false,
        reason: "invite_link_not_tracked",
      },
      tokenRecord: null,
    };
  }

  const purchaseAccess = await findPurchaseAccess(tokenRecord.payment_intent_id);

  if (
    !purchaseAccess ||
    purchaseAccess.purchase.outcome !== "succeeded" ||
    !isOfferEligibleForTelegramAccessLink(purchaseAccess.purchase.offerExternalId ?? "")
  ) {
    await upsertTelegramAccessTokenRecord({
      ...tokenRecord,
      last_error: "payment_not_available",
      status: "revoked",
    });

    return {
      purchaseAccess: null,
      resolvedResult: {
        handled: false,
        reason: "payment_not_available",
      },
      tokenRecord: null,
    };
  }

  return {
    purchaseAccess,
    resolvedResult: null,
    tokenRecord,
  };
};

// One moment per join: the window starts at the same time the join is stamped with.
const prepareTelegramJoinAccess = async (
  purchaseAccess: PurchaseAccess,
  now: Date,
): Promise<TelegramJoinAccessContext> => {
  const { offerExternalId, paymentIntentId } = purchaseAccess.purchase;
  const hasTimedAccess = isTimedAccessOfferId(offerExternalId ?? "");
  const purchaseAccessWithWindow = hasTimedAccess
    ? await startTimedAccessWindowOnJoin(purchaseAccess, now)
    : purchaseAccess;

  return {
    accessExpiresAt: hasTimedAccess
      ? getPurchaseAccessExpiresAt(purchaseAccessWithWindow)
      : null,
    existingBinding: await findTelegramUserBindingByPaymentIntentId(paymentIntentId),
    hasTimedAccess,
    purchaseAccess: purchaseAccessWithWindow,
  };
};

const tryRemoveRejectedTelegramMember = async ({
  errorMessage,
  ignoreMissingMember,
  normalizedChatId,
  normalizedUserId,
}: Pick<TelegramMembershipIdentity, "normalizedChatId" | "normalizedUserId"> & {
  errorMessage: string;
  ignoreMissingMember?: boolean;
}): Promise<void> => {
  try {
    await kickUnexpectedMember(normalizedChatId, normalizedUserId);
  } catch (error) {
    if (ignoreMissingMember && shouldIgnoreKickFailure(error)) {
      return;
    }

    logSafeError(errorMessage, error);
  }
};

const isInviteClaimedByAnotherUser = ({
  normalizedUserId,
  tokenRecord,
}: Pick<TelegramMembershipIdentity, "normalizedUserId"> & {
  tokenRecord: TelegramAccessTokenRecord;
}) =>
  tokenRecord.status === "used" &&
  Boolean(tokenRecord.telegram_user_id.trim()) &&
  tokenRecord.telegram_user_id !== normalizedUserId;

const hasClosedBindingForSameUser = ({
  existingBinding,
  normalizedUserId,
  tokenRecord,
}: Pick<TelegramMembershipIdentity, "normalizedUserId"> & {
  existingBinding: TelegramUserBindingRecord | null;
  tokenRecord: TelegramAccessTokenRecord;
}) =>
  tokenRecord.status === "used" &&
  existingBinding?.telegram_user_id.trim() === normalizedUserId &&
  (existingBinding.status === "left" || existingBinding.status === "revoked");

const isBindingClaimedByAnotherUser = ({
  existingBinding,
  normalizedUserId,
}: Pick<TelegramMembershipIdentity, "normalizedUserId"> & {
  existingBinding: TelegramUserBindingRecord | null;
}) =>
  Boolean(existingBinding?.telegram_user_id.trim()) &&
  existingBinding?.telegram_user_id !== normalizedUserId;

/** The binding fields that repeat the purchase and the join, whatever its result. */
const describeJoinBinding = (
  { accessExpiresAt, existingBinding, purchaseAccess }: TelegramJoinAccessContext,
  identity: TelegramMembershipIdentity,
) => ({
  access_expires_at: accessExpiresAt?.toISOString() ?? "",
  bound_at: existingBinding?.bound_at || toUtcIso(identity.now),
  chat_id: identity.normalizedChatId,
  customer_email: purchaseAccess.purchase.customerEmailSnapshot ?? "",
  // The used invite is not kept: the token row holds it until the nightly erase.
  invite_link: "",
  last_seen_at: toUtcIso(identity.now),
  offer_id: purchaseAccess.purchase.offerExternalId ?? "",
  payment_intent_id: purchaseAccess.purchase.paymentIntentId,
  product_id: purchaseAccess.purchase.productExternalId ?? "",
  telegram_user_id: identity.normalizedUserId,
  telegram_username: identity.normalizedUsername,
});

const revokeExpiredTelegramMembership = async ({
  accessContext,
  identity,
  tokenRecord,
}: {
  accessContext: TelegramJoinAccessContext;
  identity: TelegramMembershipIdentity;
  tokenRecord: TelegramAccessTokenRecord;
}): Promise<SyncTelegramChannelMembershipResult> => {
  await tryRemoveRejectedTelegramMember({
    errorMessage: "Failed to remove expired Telegram member",
    ignoreMissingMember: true,
    normalizedChatId: identity.normalizedChatId,
    normalizedUserId: identity.normalizedUserId,
  });

  await upsertTelegramAccessTokenRecord({
    ...tokenRecord,
    last_error: "",
    status: "expired",
  });

  await upsertTelegramUserBindingRecord({
    ...describeJoinBinding(accessContext, identity),
    revoked_at: toUtcIso(identity.now),
    revoked_reason: "expired",
    status: "revoked",
  });

  await persistTelegramPaymentAccess({
    patch: {
      revokedAt: identity.now,
      status: "revoked",
      telegramChatId: identity.normalizedChatId,
      telegramUserId: identity.normalizedUserId,
      telegramUsername: identity.normalizedUsername || null,
      updatedAt: identity.now,
    },
    purchaseAccess: accessContext.purchaseAccess,
  });

  return {
    handled: true,
  };
};

const activateTelegramMembership = async ({
  accessContext,
  identity,
  inviteLink,
  tokenRecord,
}: {
  accessContext: TelegramJoinAccessContext;
  identity: TelegramMembershipIdentity;
  inviteLink: string;
  tokenRecord: TelegramAccessTokenRecord;
}): Promise<SyncTelegramChannelMembershipResult> => {
  const claimResult = await claimTelegramAccessTokenRecord({
    accessExpiresAt: accessContext.accessExpiresAt?.toISOString() ?? "",
    chatId: identity.normalizedChatId,
    claimedAt: toUtcIso(identity.now),
    telegramUserId: identity.normalizedUserId,
    telegramUsername: identity.normalizedUsername,
    tokenHash: tokenRecord.token_hash,
  });

  if (
    claimResult.status !== "claimed" &&
    claimResult.status !== "already_claimed_by_user"
  ) {
    await tryRemoveRejectedTelegramMember({
      errorMessage: "Failed to remove user after rejected Telegram token claim",
      ignoreMissingMember: true,
      normalizedChatId: identity.normalizedChatId,
      normalizedUserId: identity.normalizedUserId,
    });

    return {
      handled: false,
      reason:
        claimResult.status === "claimed_by_another_user"
          ? "invite_claimed_by_another_user"
          : claimResult.status === "expired"
            ? "invite_expired"
            : "invite_link_not_available",
    };
  }

  await Promise.all([
    upsertTelegramUserBindingRecord({
      ...describeJoinBinding(accessContext, identity),
      revoked_at: "",
      revoked_reason: "",
      status: "active",
    }),
    persistTelegramPaymentAccess({
      patch: {
        currentTokenId: tokenRecord.token_id,
        expiresAt: accessContext.accessExpiresAt,
        revokedAt: null,
        startsAt: identity.now,
        status: "activated",
        telegramChatId: identity.normalizedChatId,
        telegramUserId: identity.normalizedUserId,
        telegramUsername: identity.normalizedUsername || null,
        updatedAt: identity.now,
      },
      purchaseAccess: accessContext.purchaseAccess,
    }),
  ]);

  if (claimResult.status === "claimed") {
    // The member limit is «at once», not «ever»: after the buyer leaves, the same
    // link would let someone else in. Closed now, like the Online Group's.
    await revokeTelegramChatInviteLink({
      chatId: identity.normalizedChatId,
      inviteLink,
    }).catch((error: unknown) =>
      logSafeError("Failed to revoke a used Telegram channel invite", error),
    );
  }

  return {
    handled: true,
  };
};

const syncTelegramMemberJoined = async ({
  identity,
  inviteLink,
}: {
  identity: TelegramMembershipIdentity;
  inviteLink?: string | null;
}): Promise<SyncTelegramChannelMembershipResult> => {
  const normalizedInviteLink = inviteLink?.trim() ?? "";

  if (!normalizedInviteLink) {
    return {
      handled: false,
      reason: "missing_invite_link",
    };
  }

  const joinRecords = await resolveTelegramJoinRecords({
    normalizedInviteLink,
  });

  if (joinRecords.resolvedResult) {
    return joinRecords.resolvedResult;
  }

  const { purchaseAccess, tokenRecord } = joinRecords;
  const accessContext = await prepareTelegramJoinAccess(purchaseAccess, identity.now);
  const rejectionContext = {
    normalizedChatId: identity.normalizedChatId,
    normalizedUserId: identity.normalizedUserId,
  };

  if (
    isInviteClaimedByAnotherUser({
      normalizedUserId: identity.normalizedUserId,
      tokenRecord,
    })
  ) {
    await tryRemoveRejectedTelegramMember({
      ...rejectionContext,
      errorMessage: "Failed to remove user with claimed Telegram invite",
    });

    return {
      handled: false,
      reason: "invite_claimed_by_another_user",
    };
  }

  if (
    hasClosedBindingForSameUser({
      existingBinding: accessContext.existingBinding,
      normalizedUserId: identity.normalizedUserId,
      tokenRecord,
    })
  ) {
    await tryRemoveRejectedTelegramMember({
      ...rejectionContext,
      errorMessage: "Failed to remove user with closed Telegram binding",
    });
    await upsertTelegramAccessTokenRecord({
      ...tokenRecord,
      last_error: "rejoin_not_allowed",
      status: "used",
    });

    return {
      handled: false,
      reason: "rejoin_not_allowed",
    };
  }

  if (
    isBindingClaimedByAnotherUser({
      existingBinding: accessContext.existingBinding,
      normalizedUserId: identity.normalizedUserId,
    })
  ) {
    await tryRemoveRejectedTelegramMember({
      ...rejectionContext,
      errorMessage: "Failed to remove user with conflicting Telegram binding",
    });

    return {
      handled: false,
      reason: "binding_claimed_by_another_user",
    };
  }

  // A timed access without an end counts as ended.
  if (
    accessContext.hasTimedAccess &&
    (accessContext.accessExpiresAt?.getTime() ?? 0) <= Date.now()
  ) {
    return revokeExpiredTelegramMembership({
      accessContext,
      identity,
      tokenRecord,
    });
  }

  return activateTelegramMembership({
    accessContext,
    identity,
    inviteLink: normalizedInviteLink,
    tokenRecord,
  });
};

export const syncTelegramChannelMembership = async ({
  chatId,
  inviteLink,
  membershipStatus,
  telegramUserId,
  telegramUsername,
}: {
  chatId: string;
  inviteLink?: string | null;
  membershipStatus: "joined" | "left";
  telegramUserId: string;
  telegramUsername?: string | null;
}): Promise<SyncTelegramChannelMembershipResult> => {
  const normalizedChatId = chatId.trim();
  const normalizedUserId = telegramUserId.trim();
  const normalizedUsername = telegramUsername?.trim() ?? "";
  const now = new Date();
  const identity: TelegramMembershipIdentity = {
    normalizedChatId,
    normalizedUserId,
    normalizedUsername,
    now,
  };

  if (!normalizedChatId || !normalizedUserId) {
    return {
      handled: false,
      reason: "missing_chat_or_user",
    };
  }

  if (membershipStatus === "left") {
    return syncTelegramMemberLeft({
      normalizedChatId,
      normalizedUserId,
      now,
    });
  }

  return syncTelegramMemberJoined({
    identity,
    inviteLink,
  });
};
