import assert from "node:assert/strict";
import test from "node:test";

import type { PurchaseAccess } from "@/db/telegram-access";
import type {
  TelegramAccessTokenRecord,
  TelegramUserBindingRecord,
} from "@/lib/telegram/access-records";

import {
  createTelegramBindingFixture,
  createTelegramTokenFixture,
} from "../../../tests/helpers/telegram-records";
import {
  claimTelegramAccessTokenRecord,
  persistTelegramPaymentAccess,
  type TelegramAccessPersistenceDependencies,
  upsertTelegramAccessTokenRecord,
  upsertTelegramUserBindingRecord,
} from "./access-persistence";

type AccessRow = NonNullable<PurchaseAccess["access"]>;

const createAccess = (fields: Partial<AccessRow> = {}) =>
  ({
    accessWorkflow: "telegram-chat",
    deliveryChannel: "telegram",
    status: "pending",
    ...fields,
  }) as AccessRow;

const purchase = { paymentIntentId: "pi_test" } as PurchaseAccess["purchase"];

const createTokenRecord = (): TelegramAccessTokenRecord => ({
  ...createTelegramTokenFixture(),
  payment_intent_id: "pi_test",
  status: "issued",
  token_hash: "token_hash_test",
  token_id: "tga_test",
});

const createBindingRecord = (): TelegramUserBindingRecord => ({
  ...createTelegramBindingFixture(),
  chat_id: "-1001",
  payment_intent_id: "pi_test",
  status: "active",
  telegram_user_id: "user_test",
});

const createDependencies = (
  overrides: Partial<TelegramAccessPersistenceDependencies> = {},
): TelegramAccessPersistenceDependencies => {
  const tokenRecord = createTokenRecord();
  const bindingRecord = createBindingRecord();

  return {
    claimToken: async () => ({ record: tokenRecord, status: "claimed" }),
    updatePaymentAccess: async () => createAccess(),
    upsertBinding: async () => bindingRecord,
    upsertToken: async () => tokenRecord,
    ...overrides,
  };
};

test("routes token, claim, and binding writes only to PostgreSQL commands", async () => {
  const calls: unknown[] = [];
  const tokenRecord = createTokenRecord();
  const bindingRecord = createBindingRecord();
  const claim = {
    claimedAt: "2026-09-01T10:00:00.000Z",
    telegramUserId: "user_test",
    telegramUsername: "username_test",
    tokenHash: "token_hash_test",
  };
  const dependencies = createDependencies({
    claimToken: async (input) => {
      calls.push(["claim", input]);
      return { record: tokenRecord, status: "claimed" };
    },
    upsertBinding: async (record) => {
      calls.push(["binding", record]);
      return record;
    },
    upsertToken: async (record) => {
      calls.push(["token", record]);
      return record;
    },
  });

  const results = await Promise.all([
    upsertTelegramAccessTokenRecord(tokenRecord, dependencies),
    claimTelegramAccessTokenRecord(claim, dependencies),
    upsertTelegramUserBindingRecord(bindingRecord, dependencies),
  ]);

  assert.deepEqual(results, [
    tokenRecord,
    { record: tokenRecord, status: "claimed" },
    bindingRecord,
  ]);
  assert.deepEqual(calls, [
    ["token", tokenRecord],
    ["claim", claim],
    ["binding", bindingRecord],
  ]);
});

type AccessCommand = Parameters<
  TelegramAccessPersistenceDependencies["updatePaymentAccess"]
>[0];

test("an access change names its purchase and keeps how the access is delivered", async () => {
  const commands: AccessCommand[] = [];
  const saved = createAccess({ status: "activated", telegramUserId: "user_test" });
  const updatedAt = new Date("2026-09-01T10:00:01.000Z");

  const result = await persistTelegramPaymentAccess({
    dependencies: createDependencies({
      updatePaymentAccess: async (command) => {
        commands.push(command);
        return saved;
      },
    }),
    patch: {
      revokedAt: null,
      status: "activated",
      telegramUserId: "user_test",
      updatedAt,
    },
    purchaseAccess: { access: createAccess(), purchase },
  });

  assert.deepEqual(commands, [
    {
      accessWorkflow: "telegram-chat",
      deliveryChannel: "telegram",
      externalTargetType: "telegram_chat",
      initialStatus: "pending",
      paymentIntentId: "pi_test",
      revokedAt: null,
      status: "activated",
      telegramUserId: "user_test",
      updatedAt,
    },
  ]);
  assert.deepEqual(result, { access: saved, purchase });
});

test("a purchase without an access gets one that promises no delivery", async () => {
  const commands: AccessCommand[] = [];
  const updatedAt = new Date("2026-09-01T10:00:01.000Z");

  await persistTelegramPaymentAccess({
    dependencies: createDependencies({
      updatePaymentAccess: async (command) => {
        commands.push(command);
        return createAccess();
      },
    }),
    patch: { updatedAt },
    purchaseAccess: { access: null, purchase },
  });

  assert.deepEqual(commands, [
    {
      accessWorkflow: null,
      deliveryChannel: null,
      externalTargetType: null,
      initialStatus: "not_required",
      paymentIntentId: "pi_test",
      updatedAt,
    },
  ]);
});
