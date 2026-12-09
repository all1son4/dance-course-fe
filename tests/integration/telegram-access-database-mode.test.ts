import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test, { after, before, type TestContext } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, {
  max: 4,
  prepare: false,
});
const applicationClient = getDatabaseClient();
let syncTelegramChannelMembership: typeof import("@/lib/telegram/channel-membership").syncTelegramChannelMembership;

before(async () => {
  ({ syncTelegramChannelMembership } = await import("@/lib/telegram/channel-membership"));
});

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

const restoreEnvironmentVariable = (name: string, value: string | undefined) => {
  if (value === undefined) {
    delete process.env[name];
    return;
  }

  process.env[name] = value;
};

const configureDatabaseOnlyTelegramAccess = (context: TestContext) => {
  const previousBotUsername = process.env.TELEGRAM_BOT_USERNAME;

  process.env.TELEGRAM_BOT_USERNAME = "write04_fixture_bot";

  context.after(() => {
    restoreEnvironmentVariable("TELEGRAM_BOT_USERNAME", previousBotUsername);
  });
};

test("[BEH-TG-01] preserves timed join and leave semantics", async (t) => {
  const suffix = randomUUID().replaceAll("-", "");
  const paymentIntentId = `pi_write04_timed_${suffix}`;
  const inviteLink = `https://t.me/+write04-${suffix}`;
  const chatId = `-100${suffix.slice(0, 12)}`;

  configureDatabaseOnlyTelegramAccess(t);

  try {
    const [purchase] = await client<{ id: string }[]>`
      INSERT INTO purchases (
        payment_intent_id,
        customer_email_snapshot,
        product_external_id,
        offer_external_id,
        amount_minor,
        currency,
        stripe_status,
        outcome
      ) VALUES (
        ${paymentIntentId},
        'write04-timed@example.test',
        'prd_7VnL4kX2mQ8s',
        'off_4BcM9pR6tH1x',
        5000,
        'eur',
        'succeeded',
        'succeeded'
      )
      RETURNING id
    `;

    assert.ok(purchase);

    const [entitlement] = await client<{ id: string }[]>`
      INSERT INTO access_entitlements (
        purchase_id,
        access_key,
        delivery_channel,
        access_workflow,
        status,
        external_target_type
      ) VALUES (
        ${purchase.id},
        'primary',
        'telegram',
        'telegram-chat',
        'token_issued',
        'telegram_chat'
      )
      RETURNING id
    `;

    assert.ok(entitlement);

    await client`
      INSERT INTO telegram_access_tokens (
        token_id,
        token_hash,
        token_value,
        purchase_id,
        entitlement_id,
        link_kind,
        chat_id,
        status,
        expires_at
      ) VALUES (
        ${`tgi_write04_${suffix}`},
        ${createHash("sha256").update(inviteLink).digest("hex")},
        ${inviteLink},
        ${purchase.id},
        ${entitlement.id},
        'channel_invite',
        ${chatId},
        'issued',
        ${new Date(Date.now() + 24 * 60 * 60 * 1_000)}
      )
    `;

    const joined = await syncTelegramChannelMembership({
      chatId,
      inviteLink,
      membershipStatus: "joined",
      telegramUserId: "write04-timed-user",
      telegramUsername: "write04_timed_username",
    });
    const [afterJoin] = await client<
      {
        bindingStatus: string;
        entitlementExpiresAt: Date | null;
        entitlementStartsAt: Date | null;
        entitlementStatus: string;
        tokenStatus: string;
      }[]
    >`
      SELECT
        binding.status AS "bindingStatus",
        entitlement.expires_at AS "entitlementExpiresAt",
        entitlement.starts_at AS "entitlementStartsAt",
        entitlement.status AS "entitlementStatus",
        token.status AS "tokenStatus"
      FROM purchases purchase
      JOIN access_entitlements entitlement
        ON entitlement.purchase_id = purchase.id
        AND entitlement.access_key = 'primary'
      JOIN telegram_access_tokens token
        ON token.purchase_id = purchase.id
      JOIN telegram_user_bindings binding
        ON binding.purchase_id = purchase.id
      WHERE purchase.payment_intent_id = ${paymentIntentId}
    `;

    assert.deepEqual(joined, { handled: true });
    assert.equal(afterJoin?.bindingStatus, "active");
    assert.equal(afterJoin?.entitlementStatus, "activated");
    assert.equal(afterJoin?.tokenStatus, "used");
    assert.ok(afterJoin?.entitlementStartsAt);
    assert.ok(afterJoin?.entitlementExpiresAt);
    assert.ok(
      afterJoin.entitlementExpiresAt.getTime() > afterJoin.entitlementStartsAt.getTime(),
    );

    const left = await syncTelegramChannelMembership({
      chatId,
      membershipStatus: "left",
      telegramUserId: "write04-timed-user",
      telegramUsername: "write04_timed_username",
    });
    const [afterLeave] = await client<
      { bindingStatus: string; entitlementStatus: string }[]
    >`
      SELECT
        binding.status AS "bindingStatus",
        entitlement.status AS "entitlementStatus"
      FROM purchases purchase
      JOIN access_entitlements entitlement
        ON entitlement.purchase_id = purchase.id
        AND entitlement.access_key = 'primary'
      JOIN telegram_user_bindings binding
        ON binding.purchase_id = purchase.id
      WHERE purchase.payment_intent_id = ${paymentIntentId}
    `;

    assert.deepEqual(left, { handled: true });
    assert.deepEqual(afterLeave, {
      bindingStatus: "left",
      entitlementStatus: "left_channel",
    });
  } finally {
    await client`
      DELETE FROM purchases
      WHERE payment_intent_id = ${paymentIntentId}
    `;
  }
});
