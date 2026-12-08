import assert from "node:assert/strict";
import test from "node:test";

import type { NightlyRun } from "@/db/nightly-runs";

import { nightlySignal } from "./system-pulse";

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
