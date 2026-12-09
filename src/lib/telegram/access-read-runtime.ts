import { domainRepositories } from "@/db/domain-repositories";
import type { PaymentRecordSnapshot } from "@/lib/payment-record";
import type {
  TelegramAccessTokenRecord,
  TelegramUserBindingRecord,
} from "@/lib/telegram/access-records";

type PaymentRecord = PaymentRecordSnapshot | null;
type TokenRecord = TelegramAccessTokenRecord | null;
type BindingRecord = TelegramUserBindingRecord | null;

export type TelegramAccessReadSource = {
  findActiveBindings: () => Promise<TelegramUserBindingRecord[]>;
  findBindingByPaymentIntentId: (paymentIntentId: string) => Promise<BindingRecord>;
  findBindingsByTelegramUserIdAndChatId: (input: {
    chatId: string;
    telegramUserId: string;
  }) => Promise<TelegramUserBindingRecord[]>;
  findLatestTokenByPaymentIntentId: (paymentIntentId: string) => Promise<TokenRecord>;
  findPaymentByIntentId: (paymentIntentId: string) => Promise<PaymentRecord>;
  findTokenByHash: (tokenHash: string) => Promise<TokenRecord>;
};

export type TelegramAccessReadDependencies = {
  database: TelegramAccessReadSource;
};

export type TelegramAccessReadOptions = {
  dependencies?: TelegramAccessReadDependencies;
};

const defaultDependencies: TelegramAccessReadDependencies = {
  database: {
    findActiveBindings: domainRepositories.telegramAccessReads.findActiveBindings,
    findBindingByPaymentIntentId:
      domainRepositories.telegramAccessReads.findBindingByPaymentIntentId,
    findBindingsByTelegramUserIdAndChatId:
      domainRepositories.telegramAccessReads.findBindingsByTelegramUserIdAndChatId,
    findLatestTokenByPaymentIntentId:
      domainRepositories.telegramAccessReads.findLatestTokenByPaymentIntentId,
    findPaymentByIntentId: domainRepositories.paymentReads.findByPaymentIntentId,
    findTokenByHash: domainRepositories.telegramAccessReads.findTokenByHash,
  },
};

const getDatabaseSource = (options?: TelegramAccessReadOptions) =>
  options?.dependencies?.database ?? defaultDependencies.database;

export const findPaymentRecordByIntentId = (
  paymentIntentId: string,
  options?: TelegramAccessReadOptions,
) => getDatabaseSource(options).findPaymentByIntentId(paymentIntentId);

export const findLatestTelegramAccessTokenRecordByPaymentIntentId = (
  paymentIntentId: string,
  options?: TelegramAccessReadOptions,
) => getDatabaseSource(options).findLatestTokenByPaymentIntentId(paymentIntentId);

export const findTelegramAccessTokenRecordByTokenHash = (
  tokenHash: string,
  options?: TelegramAccessReadOptions,
) => getDatabaseSource(options).findTokenByHash(tokenHash);

export const findTelegramUserBindingByPaymentIntentId = (
  paymentIntentId: string,
  options?: TelegramAccessReadOptions,
) => getDatabaseSource(options).findBindingByPaymentIntentId(paymentIntentId);

export const findTelegramUserBindingsByTelegramUserIdAndChatId = (
  input: { chatId: string; telegramUserId: string },
  options?: TelegramAccessReadOptions,
) => getDatabaseSource(options).findBindingsByTelegramUserIdAndChatId(input);

export const findActiveTelegramUserBindings = (options?: TelegramAccessReadOptions) =>
  getDatabaseSource(options).findActiveBindings();
