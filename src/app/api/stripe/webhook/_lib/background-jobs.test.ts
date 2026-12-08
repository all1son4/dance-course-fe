import assert from "node:assert/strict";
import test from "node:test";

import { scheduleStripeBackgroundJobs } from "./background-jobs";

test("registers the durable worker as an after-response task", async () => {
  let scheduledTask: (() => Promise<void>) | null = null;
  let runs = 0;
  const scheduled = scheduleStripeBackgroundJobs({
    run: async () => {
      runs += 1;

      return {
        inbox: {
          dead_letter: 0,
          empty: 1,
          processed: 0,
          retry: 0,
          sent: 0,
          skipped: 0,
        },
        outbox: {
          dead_letter: 0,
          empty: 1,
          processed: 0,
          retry: 0,
          sent: 0,
          skipped: 0,
        },
      };
    },
    schedule: (task) => {
      scheduledTask = task;
    },
  });

  assert.equal(scheduled, true);
  assert.equal(runs, 0);
  assert.ok(scheduledTask);
  await (scheduledTask as () => Promise<void>)();
  assert.equal(runs, 1);
});

test("keeps the acknowledgement path safe when the host rejects scheduling", () => {
  const scheduled = scheduleStripeBackgroundJobs({
    schedule: () => {
      throw new Error("request context unavailable");
    },
  });

  assert.equal(scheduled, false);
});

const counts = (retry: number) => ({
  dead_letter: 0,
  empty: 1,
  processed: 0,
  retry,
  sent: 0,
  skipped: 0,
});

test("follows the queue's backoff while jobs wait for a retry, then stops", async () => {
  const waits: number[] = [];
  const retriesPerRun = [1, 1, 0];
  let runs = 0;
  const tasks: Array<() => Promise<void>> = [];

  scheduleStripeBackgroundJobs({
    run: async () => {
      const retry = retriesPerRun[runs] ?? 0;
      runs += 1;
      return { inbox: counts(0), outbox: counts(retry) };
    },
    schedule: (task) => {
      tasks.push(task);
    },
    wait: async (delayMs) => {
      waits.push(delayMs);
    },
  });
  await tasks[0]?.();

  assert.equal(runs, 3);
  assert.deepEqual(waits, [5_500, 10_500]);
});

test("stays inside the function's time when the provider keeps failing", async () => {
  const waits: number[] = [];
  let runs = 0;
  const tasks: Array<() => Promise<void>> = [];

  scheduleStripeBackgroundJobs({
    run: async () => {
      runs += 1;
      return { inbox: counts(0), outbox: counts(1) };
    },
    schedule: (task) => {
      tasks.push(task);
    },
    wait: async (delayMs) => {
      waits.push(delayMs);
    },
  });
  await tasks[0]?.();

  assert.equal(runs, 4);
  assert.ok(waits.reduce((sum, delay) => sum + delay, 0) < 45_000);
});
