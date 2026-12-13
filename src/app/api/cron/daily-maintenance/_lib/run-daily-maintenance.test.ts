import assert from "node:assert/strict";
import test from "node:test";

import { GET } from "../route";
import { type DailyMaintenanceSteps, runDailyMaintenance } from "./run-daily-maintenance";

// A night that is not the 1st, so the monthly report is not due.
const NOW = new Date("2026-12-09T03:00:00.000Z");

const sweep = (overrides: { deferredGroups?: number; failedGroups?: number } = {}) => ({
  deferredGroups: 0,
  failedGroups: 0,
  processedGroups: 0,
  revokedBindings: 0,
  revokedGroups: 0,
  ...overrides,
});

/** Every step succeeds and records what ran; a test overrides the ones it breaks. */
const fakeSteps = (overrides: Partial<DailyMaintenanceSteps> = {}) => {
  const ran: string[] = [];
  const finished: Parameters<DailyMaintenanceSteps["finishNightlyRun"]>[] = [];
  const done =
    <T>(name: string, value: T) =>
    async () => {
      ran.push(name);
      return value;
    };
  const steps: DailyMaintenanceSteps = {
    deleteExpiredClients: done("clients", 0),
    deleteExpiredSignupAnswers: done("signup_answers", 0),
    deleteOldNightlyRuns: done("old_runs", 0),
    deleteOldOperationalEvents: done("old_events", 0),
    enqueueDueChoreoAccessReminders: done("choreo_reminders", null as never),
    enqueueDueCohortGraceReminders: done("cohort_reminders", null as never),
    enqueueDueHubExpiryReminders: done("hub_reminders", null as never),
    enqueueDuePolishTerminalReminder: done("polish_reminder", null),
    enqueueStartedHubPeriodInvites: done("hub_start_invites", null as never),
    eraseSpentTelegramAccessTokenValues: done("spent_links", null as never),
    findStripePaymentsMissingFromSite: done("stripe_reconciliation", [] as string[]),
    finishNightlyRun: async (...args) => {
      finished.push(args);
    },
    generateAndDeliverMonthlySalesReport: done("monthly_report", null as never),
    pruneExpiredPersonalData: done("personal_data", null as never),
    revokeExpiredOnlineGroupHubAccess: done("og_revocation", {
      ...sweep(),
      problems: null as never,
      stalledGroups: 0,
    }),
    revokeExpiredTelegramChannelAccess: done("channel_revocation", sweep()),
    runBusinessOperationOutboxJobs: done("business_jobs", null as never),
    runStripeBackgroundJobs: done("payment_jobs", null as never),
    startNightlyRun: async () => "run-1",
    ...overrides,
  };
  return { finished, ran, steps };
};

test("a quiet night answers ok and records a clean run", async () => {
  const { finished, ran, steps } = fakeSteps();

  const { body, status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.ok(ran.includes("payment_jobs") && ran.includes("old_runs"));
  assert.deepEqual(finished, [["run-1", { failedSteps: [], revokeFailures: 0 }]]);
});

test("a failing step does not stop the others and is recorded by its code", async () => {
  const { finished, ran, steps } = fakeSteps({
    enqueueDueHubExpiryReminders: async () => {
      throw new Error("boom");
    },
    revokeExpiredTelegramChannelAccess: async () => {
      throw new Error("database down");
    },
  });

  const { body, status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 500);
  assert.equal(body.ok, false);
  // The other sweep keeps its result when one of the two fails.
  assert.notEqual(body.accessRevocationResult?.onlineGroup, null);
  assert.ok(ran.includes("og_revocation"));
  assert.ok(ran.includes("cohort_reminders") && ran.includes("payment_jobs"));
  assert.deepEqual(finished[0]?.[1].failedSteps, ["access_revocation", "hub_reminders"]);
});

test("a Stripe payment the site never heard of makes the night fail", async () => {
  const { finished, ran, steps } = fakeSteps({
    findStripePaymentsMissingFromSite: async () => ["pi_missing_1", "pi_missing_2"],
  });

  const { body, status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 500);
  assert.equal(body.missingStripePayments, 2);
  assert.ok(ran.includes("old_runs"));
  assert.deepEqual(finished[0]?.[1].failedSteps, ["stripe_missing_payments"]);
});

test("a reconciliation that cannot reach Stripe is a failed step, not a finding", async () => {
  const { finished, steps } = fakeSteps({
    findStripePaymentsMissingFromSite: async () => {
      throw new Error("stripe down");
    },
  });

  const { body } = await runDailyMaintenance(NOW, steps);

  assert.equal(body.stripeReconciliationError, "stripe_reconciliation_failed");
  assert.equal(body.missingStripePayments, null);
  assert.deepEqual(finished[0]?.[1].failedSteps, ["stripe_reconciliation"]);
});

test("a failed retention sweep is its own step and the night still finishes", async () => {
  const { finished, ran, steps } = fakeSteps({
    pruneExpiredPersonalData: async () => {
      throw new Error("database down");
    },
  });

  const { body, status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 500);
  assert.equal(body.personalDataError, "personal_data_retention_failed");
  assert.ok(ran.includes("old_runs"));
  assert.deepEqual(finished[0]?.[1].failedSteps, ["personal_data"]);
});

test("members that could not be removed make the night fail", async () => {
  const { finished, steps } = fakeSteps({
    revokeExpiredTelegramChannelAccess: async () => sweep({ failedGroups: 2 }),
  });

  const { body, status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 500);
  assert.equal(body.revokeFailures, 2);
  assert.deepEqual(finished[0]?.[1], { failedSteps: [], revokeFailures: 2 });
});

test("removals left for the next night are a visible failure", async () => {
  const { finished, steps } = fakeSteps({
    revokeExpiredTelegramChannelAccess: async () => sweep({ deferredGroups: 3 }),
  });

  const { status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 500);
  assert.deepEqual(finished[0]?.[1].failedSteps, ["access_revocation_time_budget"]);
});

test("the night runs even when its mark cannot be written", async () => {
  const { finished, ran, steps } = fakeSteps({
    startNightlyRun: async () => {
      throw new Error("database down");
    },
  });

  const { status } = await runDailyMaintenance(NOW, steps);

  assert.equal(status, 200);
  assert.ok(ran.includes("payment_jobs"));
  assert.deepEqual(finished, []);
});

test("a wrong cron secret is refused before anything runs", async (t) => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "right-secret";
  t.after(() => {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  });

  const response = await GET(
    new Request("https://example.test/api/cron/daily-maintenance", {
      headers: { authorization: "Bearer wrong-secret" },
    }),
  );

  assert.equal(response.status, 401);
});

test("on a report night the report is built after payments are recovered", async () => {
  const { ran, steps } = fakeSteps();

  await runDailyMaintenance(new Date("2026-12-01T03:00:00.000Z"), steps);

  assert.ok(ran.indexOf("payment_jobs") < ran.indexOf("monthly_report"));
  assert.ok(ran.includes("monthly_report"));
});
