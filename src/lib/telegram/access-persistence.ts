import { updateTelegramAccessInDatabase } from "@/db/telegram-access";
import {
  claimTelegramAccessTokenRecordInDatabase,
  upsertTelegramAccessTokenRecordToDatabase,
} from "@/db/telegram-access-token-records";
import { upsertTelegramUserBindingRecordToDatabase } from "@/db/telegram-user-binding-records";
import {
  getExternalTargetType,
  normalizeAccessStatus,
  type PaymentRecordSnapshot,
} from "@/lib/payment-record";
import type {
  TelegramAccessTokenRecord,
  TelegramUserBindingRecord,
} from "@/lib/telegram/access-records";

export type TelegramPaymentAccessPatch = Partial<
  Pick<
    PaymentRecordSnapshot,
    | "telegram_access_expires_at"
    | "telegram_access_revoked_at"
    | "telegram_access_status"
    | "telegram_channel_chat_id"
    | "telegram_token_expires_at"
    | "telegram_token_id"
    | "telegram_token_used_at"
    | "telegram_user_id"
    | "telegram_username"
    | "updated_at"
  >
>;

export type TelegramAccessPersistenceDependencies = {
  claimToken: typeof claimTelegramAccessTokenRecordInDatabase;
  updatePaymentAccess: typeof updateTelegramAccessInDatabase;
  upsertBinding: typeof upsertTelegramUserBindingRecordToDatabase;
  upsertToken: typeof upsertTelegramAccessTokenRecordToDatabase;
};

const defaultDependencies: TelegramAccessPersistenceDependencies = {
  claimToken: claimTelegramAccessTokenRecordInDatabase,
  updatePaymentAccess: updateTelegramAccessInDatabase,
  upsertBinding: upsertTelegramUserBindingRecordToDatabase,
  upsertToken: upsertTelegramAccessTokenRecordToDatabase,
};

const trimOrNull = (value: string | null | undefined) => value?.trim() || null;

const parseOptionalDate = (value: string | undefined) => {
  if (value === undefined) {
    return undefined;
  }

  const normalizedValue = value.trim();

  if (!normalizedValue) {
    return null;
  }

  const timestamp = Date.parse(normalizedValue);

  if (!Number.isFinite(timestamp)) {
    throw new Error("telegram_access_invalid_timestamp");
  }

  return new Date(timestamp);
};

export const upsertTelegramAccessTokenRecord = (
  record: TelegramAccessTokenRecord,
  dependencies: TelegramAccessPersistenceDependencies = defaultDependencies,
) => dependencies.upsertToken(record);

export const claimTelegramAccessTokenRecord = (
  claim: Parameters<typeof claimTelegramAccessTokenRecordInDatabase>[0],
  dependencies: TelegramAccessPersistenceDependencies = defaultDependencies,
) => dependencies.claimToken(claim);

export const upsertTelegramUserBindingRecord = (
  record: TelegramUserBindingRecord,
  dependencies: TelegramAccessPersistenceDependencies = defaultDependencies,
) => dependencies.upsertBinding(record);

export const persistTelegramPaymentAccess = async ({
  dependencies = defaultDependencies,
  patch,
  paymentRecord,
}: {
  dependencies?: TelegramAccessPersistenceDependencies;
  patch: TelegramPaymentAccessPatch;
  paymentRecord: PaymentRecordSnapshot;
}) => {
  const updatedAtValue = patch.updated_at?.trim() || new Date().toISOString();
  const updatedAtTimestamp = Date.parse(updatedAtValue);

  if (!Number.isFinite(updatedAtTimestamp)) {
    throw new Error("telegram_access_invalid_updated_at");
  }

  const delivery = {
    accessWorkflow: trimOrNull(paymentRecord.access_workflow),
    deliveryChannel: trimOrNull(paymentRecord.delivery_channel),
  };
  const paymentProjection = await dependencies.updatePaymentAccess({
    ...delivery,
    ...(patch.telegram_token_id === undefined
      ? {}
      : { currentTokenId: trimOrNull(patch.telegram_token_id) }),
    ...(patch.telegram_access_expires_at === undefined
      ? {}
      : { expiresAt: parseOptionalDate(patch.telegram_access_expires_at) }),
    externalTargetType: getExternalTargetType(delivery),
    initialStatus: normalizeAccessStatus(paymentRecord.telegram_access_status, delivery),
    paymentIntentId: paymentRecord.payment_intent_id,
    ...(patch.telegram_access_revoked_at === undefined
      ? {}
      : { revokedAt: parseOptionalDate(patch.telegram_access_revoked_at) }),
    ...(patch.telegram_token_used_at === undefined
      ? {}
      : { startsAt: parseOptionalDate(patch.telegram_token_used_at) }),
    ...(patch.telegram_access_status === undefined
      ? {}
      : {
          status: normalizeAccessStatus(patch.telegram_access_status, delivery),
        }),
    ...(patch.telegram_channel_chat_id === undefined
      ? {}
      : { telegramChatId: trimOrNull(patch.telegram_channel_chat_id) }),
    ...(patch.telegram_user_id === undefined
      ? {}
      : { telegramUserId: trimOrNull(patch.telegram_user_id) }),
    ...(patch.telegram_username === undefined
      ? {}
      : { telegramUsername: trimOrNull(patch.telegram_username) }),
    updatedAt: new Date(updatedAtTimestamp),
  });

  return {
    ...paymentProjection,
    ...patch,
    updated_at: updatedAtValue,
  };
};

export { findPaymentRecordByIntentIdFromDatabase as findPaymentRecordByIntentId } from "@/db/payment-records";
export {
  findLatestTelegramAccessTokenRecordByPaymentIntentIdFromDatabase as findLatestTelegramAccessTokenRecordByPaymentIntentId,
  findTelegramAccessTokenRecordByTokenHashFromDatabase as findTelegramAccessTokenRecordByTokenHash,
} from "@/db/telegram-access-token-records";
export {
  findActiveTelegramUserBindingsFromDatabase as findActiveTelegramUserBindings,
  findTelegramUserBindingByPaymentIntentIdFromDatabase as findTelegramUserBindingByPaymentIntentId,
  findTelegramUserBindingsByTelegramUserIdAndChatIdFromDatabase as findTelegramUserBindingsByTelegramUserIdAndChatId,
} from "@/db/telegram-user-binding-records";
