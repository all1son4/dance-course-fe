import assert from "node:assert/strict";
import test from "node:test";

import type { NightlyRun } from "@/db/nightly-runs";
import type { TelegramWebhookInfo } from "@/lib/telegram/bot-api";

import {
  clientCleanupSignal,
  nightlySignal,
  telegramWebhookSignal,
} from "./system-pulse";

const NOW = new Date("2026-12-09T09:00:00.000Z");
const HOUR = 3_600_000;

const run = (overrides: Partial<NightlyRun> = {}): NightlyRun => ({
  createdAt: new Date(NOW.getTime() - 6 * HOUR),
  failedSteps: [],
  finishedAt: new Date(NOW.getTime() - 6 * HOUR + 60_000),
  id: "run",
  ok: true,
  revokeFailures: 0,
  startedAt: new Date(NOW.getTime() - 6 * HOUR),
  ...overrides,
});

test("a clean night is green and says when it ran", () => {
  const signal = nightlySignal({ latest: run(), latestOk: run() }, NOW);

  assert.equal(signal.tone, "success");
  assert.equal(signal.value, "Прошёл 6 ч назад");
});

test("a failed night names its steps and the members left in chats", () => {
  const failed = run({
    failedSteps: ["monthly_report", "unknown_step"],
    ok: false,
    revokeFailures: 2,
  });
  const signal = nightlySignal({ latest: failed, latestOk: null }, NOW);

  assert.equal(signal.tone, "danger");
  assert.equal(signal.value, "Были сбои");
  assert.match(signal.detail, /Не выполнилось: месячный отчёт, unknown_step\./u);
  assert.match(signal.detail, /закончившимся доступом: 2\./u);
});

test("payments that never reached the site get their own sentence, not «не выполнилось»", () => {
  const found = run({ failedSteps: ["stripe_missing_payments"], ok: false });
  const signal = nightlySignal({ latest: found, latestOk: null }, NOW);

  assert.equal(signal.tone, "danger");
  assert.match(signal.detail, /оплаты, о которых сайт не узнал/u);
  assert.match(signal.detail, /«Resend»/u);
  assert.doesNotMatch(signal.detail, /Не выполнилось/u);

  const unreachable = run({ failedSteps: ["stripe_reconciliation"], ok: false });
  assert.match(
    nightlySignal({ latest: unreachable, latestOk: null }, NOW).detail,
    /Не выполнилось: сверка оплат со Stripe\./u,
  );
});

test("no run for more than a day is red", () => {
  const old = run({ startedAt: new Date(NOW.getTime() - 30 * HOUR) });
  const signal = nightlySignal({ latest: old, latestOk: old }, NOW);

  assert.equal(signal.tone, "danger");
  assert.equal(signal.value, "Не было больше суток");
});

test("a run that wrote no end is red once it is clearly over", () => {
  const unfinished = run({ finishedAt: null, ok: null });

  assert.equal(nightlySignal({ latest: unfinished, latestOk: null }, NOW).tone, "danger");
  assert.equal(
    nightlySignal(
      {
        latest: run({
          finishedAt: null,
          ok: null,
          startedAt: new Date(NOW.getTime() - 60_000),
        }),
        latestOk: null,
      },
      NOW,
    ).value,
    "Идёт сейчас",
  );
});

test("before the first marked run the signal waits, not alarms", () => {
  const signal = nightlySignal({ latest: null, latestOk: null }, NOW);

  assert.equal(signal.tone, "neutral");
});

const webhook = (overrides: Partial<TelegramWebhookInfo> = {}): TelegramWebhookInfo => ({
  allowed_updates: ["message", "chat_member"],
  max_connections: 1,
  pending_update_count: 0,
  url: "https://example.test/api/telegram/webhook",
  ...overrides,
});

test("a webhook with both update kinds is green", () => {
  assert.equal(telegramWebhookSignal(webhook(), NOW).tone, "success");
});

test("a webhook on Telegram's default list cannot see joins and is red", () => {
  for (const info of [
    webhook({ allowed_updates: undefined }),
    webhook({ allowed_updates: ["message"] }),
  ]) {
    const signal = telegramWebhookSignal(info, NOW);
    assert.equal(signal.tone, "danger");
    assert.equal(signal.value, "Не видит входы в чаты");
  }
});

test("a webhook on several connections is yellow: updates can arrive out of order", () => {
  for (const info of [
    webhook({ max_connections: undefined }),
    webhook({ max_connections: 40 }),
  ]) {
    const signal = telegramWebhookSignal(info, NOW);
    assert.equal(signal.tone, "warning");
    assert.equal(signal.value, "Не по порядку");
  }
});

test("a webhook without messages is red for the bot's commands", () => {
  const signal = telegramWebhookSignal(
    webhook({ allowed_updates: ["chat_member"] }),
    NOW,
  );

  assert.equal(signal.tone, "danger");
  assert.equal(signal.value, "Не получает сообщения");
});

test("clients the nightly limit held back show as waiting, and nothing shows otherwise", () => {
  const lastNight = new Date("2028-12-15T03:00:00Z");
  const day = (iso: string) => ({ deletesOnIso: iso });
  const soon = [
    day("2028-12-14T10:00:00Z"),
    day("2028-12-14T10:00:00Z"),
    // Their day came after the last night: the next night takes them, nobody waits.
    day("2028-12-15T10:00:00Z"),
    day("2028-12-20T10:00:00Z"),
  ];
  const signal = clientCleanupSignal(soon, lastNight);
  assert.equal(signal?.value, "Ждут удаления: 2");
  assert.equal(signal?.tone, "warning");
  assert.match(signal?.detail ?? "", /не больше 10 человек/u);
  assert.equal(clientCleanupSignal(soon.slice(2), lastNight), null);
  assert.equal(clientCleanupSignal(soon, null), null);
  assert.equal(clientCleanupSignal(null, lastNight), null);
});
