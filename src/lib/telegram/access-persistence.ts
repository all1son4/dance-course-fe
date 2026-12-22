import {
  type PurchaseAccess,
  updateTelegramAccessInDatabase,
} from "@/db/telegram-access";
import {
  claimTelegramAccessTokenRecordInDatabase,
  upsertTelegramAccessTokenRecordToDatabase,
} from "@/db/telegram-access-token-records";
import { upsertTelegramUserBindingRecordToDatabase } from "@/db/telegram-user-binding-records";
import { getExternalTargetType } from "@/lib/payment-record";
import type {
  TelegramAccessTokenRecord,
  TelegramUserBindingRecord,
} from "@/lib/telegram/access-records";

/** What a delivery step changes on the access; the rest stays as stored. */
type PurchaseAccessPatch = Partial<
  Pick<
    NonNullable<PurchaseAccess["access"]>,
    | "currentTokenId"
    | "expiresAt"
    | "revokedAt"
    | "startsAt"
    | "status"
    | "telegramChatId"
    | "telegramUserId"
    | "telegramUsername"
  >
> & { updatedAt: Date };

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
  purchaseAccess: { access, purchase },
}: {
  dependencies?: TelegramAccessPersistenceDependencies;
  patch: PurchaseAccessPatch;
  purchaseAccess: PurchaseAccess;
}): Promise<PurchaseAccess> => {
  const delivery = {
    accessWorkflow: access?.accessWorkflow ?? null,
    deliveryChannel: access?.deliveryChannel ?? null,
  };

  return {
    access: await dependencies.updatePaymentAccess({
      ...delivery,
      externalTargetType: getExternalTargetType(delivery),
      initialStatus: access?.status ?? "not_required",
      paymentIntentId: purchase.paymentIntentId,
      ...patch,
    }),
    purchase,
  };
};

export { findPurchaseAccess } from "@/db/telegram-access";
export {
  findLatestTelegramAccessTokenRecordByPaymentIntentIdFromDatabase as findLatestTelegramAccessTokenRecordByPaymentIntentId,
  findTelegramAccessTokenRecordByTokenHashFromDatabase as findTelegramAccessTokenRecordByTokenHash,
} from "@/db/telegram-access-token-records";
export {
  findActiveTelegramUserBindingsFromDatabase as findActiveTelegramUserBindings,
  findTelegramUserBindingByPaymentIntentIdFromDatabase as findTelegramUserBindingByPaymentIntentId,
  findTelegramUserBindingsByTelegramUserIdAndChatIdFromDatabase as findTelegramUserBindingsByTelegramUserIdAndChatId,
} from "@/db/telegram-user-binding-records";
