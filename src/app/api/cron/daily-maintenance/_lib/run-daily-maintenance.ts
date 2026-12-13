import { deleteExpiredClients } from "@/db/client-retention";
import { pruneExpiredPersonalData } from "@/db/data-retention";
import {
  deleteOldNightlyRuns,
  finishNightlyRun,
  startNightlyRun,
} from "@/db/nightly-runs";
import { deleteOldOperationalEvents } from "@/db/operational-events";
import { deleteExpiredSignupAnswers } from "@/db/signup-forms-admin";
import { eraseSpentTelegramAccessTokenValues } from "@/db/telegram-access-token-records";
import {
  enqueueDuePolishTerminalReminder,
  runBusinessOperationOutboxJobs,
} from "@/lib/business-operation-outbox";
import { enqueueDueChoreoAccessReminders } from "@/lib/choreo-access-reminder-delivery";
import { enqueueDueHubExpiryReminders } from "@/lib/hub-expiry-reminder-delivery";
import { enqueueStartedHubPeriodInvites } from "@/lib/hub-period-start-invite-delivery";
import {
  generateAndDeliverMonthlySalesReport,
  getScheduledMonthlySalesReportPeriod,
  toMonthlySalesReportDeliveryResponse,
} from "@/lib/monthly-sales-report";
import { enqueueDueCohortGraceReminders } from "@/lib/online-group/cohort-admin";
import { logSafeError } from "@/lib/safe-error-log";
import { runStripeBackgroundJobs } from "@/lib/stripe-events/background-jobs";
import { findStripePaymentsMissingFromSite } from "@/lib/stripe-reconciliation";
import { revokeExpiredTelegramChannelAccess } from "@/lib/telegram/channel-access-expiry";
import { revokeExpiredOnlineGroupHubAccess } from "@/lib/telegram/online-group-hub-expiry";

/** The removals get two minutes, so the later steps always have time to run. */
const ACCESS_REVOCATION_BUDGET_MS = 120_000;

export const dailyMaintenanceSteps = {
  deleteExpiredClients,
  deleteExpiredSignupAnswers,
  deleteOldNightlyRuns,
  deleteOldOperationalEvents,
  enqueueDueChoreoAccessReminders,
  enqueueDueCohortGraceReminders,
  enqueueDueHubExpiryReminders,
  enqueueDuePolishTerminalReminder,
  enqueueStartedHubPeriodInvites,
  eraseSpentTelegramAccessTokenValues,
  findStripePaymentsMissingFromSite,
  finishNightlyRun,
  generateAndDeliverMonthlySalesReport,
  pruneExpiredPersonalData,
  revokeExpiredOnlineGroupHubAccess,
  revokeExpiredTelegramChannelAccess,
  runBusinessOperationOutboxJobs,
  runStripeBackgroundJobs,
  startNightlyRun,
};

export type DailyMaintenanceSteps = typeof dailyMaintenanceSteps;

/**
 * The nightly maintenance: every step runs even when another failed, and the run is
 * recorded (`nightly_runs`) so the admin pulse shows a failed or missing night.
 */
export async function runDailyMaintenance(
  now: Date,
  steps: DailyMaintenanceSteps = dailyMaintenanceSteps,
) {
  // Step codes in run order; the admin pulse names them in Russian.
  const failedSteps: string[] = [];

  let runId: string | null = null;
  try {
    runId = await steps.startNightlyRun(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to record the run", error);
  }

  let accessRevocationResult: {
    onlineGroup: Awaited<ReturnType<typeof revokeExpiredOnlineGroupHubAccess>> | null;
    standard: Awaited<ReturnType<typeof revokeExpiredTelegramChannelAccess>> | null;
  } | null = null;
  let accessRevocationError: string | null = null;
  let choreoRemindersResult: Awaited<
    ReturnType<typeof enqueueDueChoreoAccessReminders>
  > | null = null;
  let choreoRemindersError: string | null = null;
  let hubStartInvitesResult: Awaited<
    ReturnType<typeof enqueueStartedHubPeriodInvites>
  > | null = null;
  let hubStartInvitesError: string | null = null;
  let hubRemindersResult: Awaited<
    ReturnType<typeof enqueueDueHubExpiryReminders>
  > | null = null;
  let hubRemindersError: string | null = null;
  let cohortRemindersResult: Awaited<
    ReturnType<typeof enqueueDueCohortGraceReminders>
  > | null = null;
  let cohortRemindersError: string | null = null;
  let businessJobsError: string | null = null;
  let businessJobsResult: Awaited<
    ReturnType<typeof runBusinessOperationOutboxJobs>
  > | null = null;
  let monthlySalesReportResult: ReturnType<
    typeof toMonthlySalesReportDeliveryResponse
  > | null = null;
  let monthlySalesReportError: string | null = null;
  let paymentJobsError: string | null = null;
  let paymentJobsResult: Awaited<ReturnType<typeof runStripeBackgroundJobs>> | null =
    null;
  let polishTerminalReminderError: string | null = null;
  let spentInviteLinksError: string | null = null;
  let spentInviteLinksResult: Awaited<
    ReturnType<typeof eraseSpentTelegramAccessTokenValues>
  > | null = null;
  let polishTerminalReminderResult: Awaited<
    ReturnType<typeof enqueueDuePolishTerminalReminder>
  > = null;

  // Sign-up answers keep 12 months after their round stopped taking answers.
  // First, not last: one quick delete in the database, so a later step that
  // runs out of the function's time never leaves answers past their date.
  let signupAnswersError: string | null = null;
  let signupAnswersDeleted: number | null = null;
  try {
    signupAnswersDeleted = await steps.deleteExpiredSignupAnswers(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to delete expired sign-up answers", error);
    signupAnswersError = "delete_expired_signup_answers_failed";
    failedSteps.push("signup_answers");
  }

  // Clients without a purchase: 24 months after their own last action, or the
  // day Anna kept them to. After the answers, so their form lines are written.
  let clientsError: string | null = null;
  let clientsDeleted: number | null = null;
  try {
    clientsDeleted = await steps.deleteExpiredClients(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to delete expired clients", error);
    clientsError = "delete_expired_clients_failed";
    failedSteps.push("clients");
  }

  // Each sweep keeps its own result when the other one fails.
  const deadline = Date.now() + ACCESS_REVOCATION_BUDGET_MS;
  const [standard, onlineGroup] = await Promise.allSettled([
    steps.revokeExpiredTelegramChannelAccess({ deadline }),
    steps.revokeExpiredOnlineGroupHubAccess({ deadline }),
  ]);
  accessRevocationResult = {
    onlineGroup: onlineGroup.status === "fulfilled" ? onlineGroup.value : null,
    standard: standard.status === "fulfilled" ? standard.value : null,
  };
  for (const settled of [standard, onlineGroup]) {
    if (settled.status === "rejected") {
      logSafeError(
        "Daily maintenance: failed to revoke expired Telegram access",
        settled.reason,
      );
      accessRevocationError ??=
        settled.reason instanceof Error
          ? settled.reason.message
          : "revoke_expired_access_failed";
    }
  }
  if (accessRevocationError) failedSteps.push("access_revocation");
  const revokeFailures =
    (accessRevocationResult.standard?.failedGroups ?? 0) +
    (accessRevocationResult.onlineGroup?.failedGroups ?? 0);
  if (
    (accessRevocationResult.standard?.deferredGroups ?? 0) +
      (accessRevocationResult.onlineGroup?.deferredGroups ?? 0) >
    0
  ) {
    failedSteps.push("access_revocation_time_budget");
  }

  // Every night of the month's last week while Polish sales wait for the terminal.
  try {
    polishTerminalReminderResult = await steps.enqueueDuePolishTerminalReminder(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to schedule Polish terminal reminder", error);
    polishTerminalReminderError = "polish_terminal_reminder_failed";
    failedSteps.push("polish_reminder");
  }

  try {
    choreoRemindersResult = await steps.enqueueDueChoreoAccessReminders(now);
  } catch (error) {
    logSafeError(
      "Daily maintenance: failed to schedule choreography access reminders",
      error,
    );
    choreoRemindersError = "choreo_access_reminders_failed";
    failedSteps.push("choreo_reminders");
  }

  // HUB-D37: invites for paid Hub periods that began today; the business outbox run
  // below creates and mails them.
  try {
    hubStartInvitesResult = await steps.enqueueStartedHubPeriodInvites(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to schedule Hub start invites", error);
    hubStartInvitesError = "hub_start_invites_failed";
    failedSteps.push("hub_start_invites");
  }

  // HUB-06: emails 7 and 3 days before a self-paid Hub ends.
  try {
    hubRemindersResult = await steps.enqueueDueHubExpiryReminders(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to schedule Hub reminders", error);
    hubRemindersError = "hub_reminders_failed";
    failedSteps.push("hub_reminders");
  }

  // HUB-D29: the bot's reminder in a closed cohort's chat a day before the Plus Hub ends.
  try {
    cohortRemindersResult = await steps.enqueueDueCohortGraceReminders(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to schedule cohort reminders", error);
    cohortRemindersError = "cohort_reminders_failed";
    failedSteps.push("cohort_reminders");
  }

  try {
    businessJobsResult = await steps.runBusinessOperationOutboxJobs({
      limit: 100,
      timeBudgetMs: 90_000,
    });
  } catch (error) {
    logSafeError("Daily maintenance: business outbox recovery failed", error);
    businessJobsError = "business_outbox_recovery_failed";
    failedSteps.push("business_jobs");
  }

  // Payment recovery runs after the established maintenance journeys, so a queue or
  // provider slowdown cannot prevent access revocation.
  try {
    paymentJobsResult = await steps.runStripeBackgroundJobs({
      inboxLimit: 8,
      outboxLimit: 16,
    });
  } catch (error) {
    logSafeError("Daily maintenance: Stripe background recovery failed", error);
    paymentJobsError = "stripe_background_recovery_failed";
    failedSteps.push("payment_jobs");
  }

  // В5: a succeeded payment the site never heard of (webhook or its secret broken)
  // turns the night red, one journal line per payment; nothing is bought for it here.
  let stripeReconciliationError: string | null = null;
  let missingStripePayments: number | null = null;
  try {
    const missing = await steps.findStripePaymentsMissingFromSite(now);
    missingStripePayments = missing.length;
    for (const paymentIntentId of missing) {
      logSafeError(
        "Daily maintenance: a Stripe payment never reached the site",
        new Error("stripe_payment_missing_from_site"),
        { reference: paymentIntentId },
      );
    }
    if (missing.length > 0) failedSteps.push("stripe_missing_payments");
  } catch (error) {
    logSafeError("Daily maintenance: Stripe reconciliation failed", error);
    stripeReconciliationError = "stripe_reconciliation_failed";
    failedSteps.push("stripe_reconciliation");
  }

  // After payment recovery, so a sale whose event was still retrying is in the report.
  const scheduledMonthlySalesReportPeriod = getScheduledMonthlySalesReportPeriod(now);

  if (scheduledMonthlySalesReportPeriod) {
    try {
      const result = await steps.generateAndDeliverMonthlySalesReport({
        referenceDate: now,
        reportMonth: scheduledMonthlySalesReportPeriod.month,
      });

      monthlySalesReportResult = toMonthlySalesReportDeliveryResponse(result);
    } catch (error) {
      logSafeError("Daily maintenance: failed to generate monthly sales report", error);
      monthlySalesReportError =
        error instanceof Error ? error.message : "monthly_sales_report_failed";
      failedSteps.push("monthly_report");
    }
  }

  // HARD-03: after revocation, which may still need an issued link, erase the
  // clear links that can no longer be used.
  try {
    spentInviteLinksResult = await steps.eraseSpentTelegramAccessTokenValues(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to erase spent invite links", error);
    spentInviteLinksError = "erase_spent_invite_links_failed";
    failedSteps.push("spent_links");
  }

  // The event log and the run marks keep 90 days; older ones go.
  let oldEventsError: string | null = null;
  let oldEventsDeleted: number | null = null;
  try {
    oldEventsDeleted = await steps.deleteOldOperationalEvents(now);
    await steps.deleteOldNightlyRuns(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to delete old operational events", error);
    oldEventsError = "delete_old_operational_events_failed";
    failedSteps.push("old_records");
  }

  // Personal data past its retention (waitlist, raw copies, checks, used links).
  let personalDataError: string | null = null;
  let personalDataResult: Awaited<ReturnType<typeof pruneExpiredPersonalData>> | null =
    null;
  try {
    personalDataResult = await steps.pruneExpiredPersonalData(now);
  } catch (error) {
    logSafeError("Daily maintenance: failed to delete expired personal data", error);
    personalDataError = "personal_data_retention_failed";
    failedSteps.push("personal_data");
  }

  if (runId) {
    try {
      await steps.finishNightlyRun(runId, { failedSteps, revokeFailures });
    } catch (error) {
      logSafeError("Daily maintenance: failed to record the run", error);
    }
  }

  const ok = failedSteps.length === 0 && revokeFailures === 0;

  return {
    body: {
      accessRevocationError,
      accessRevocationResult,
      choreoRemindersError,
      choreoRemindersResult,
      hubStartInvitesError,
      hubStartInvitesResult,
      hubRemindersError,
      hubRemindersResult,
      cohortRemindersError,
      cohortRemindersResult,
      businessJobsError,
      businessJobsResult,
      monthlySalesReportError,
      monthlySalesReportResult,
      paymentJobsError,
      paymentJobsResult,
      missingStripePayments,
      personalDataError,
      personalDataResult,
      stripeReconciliationError,
      spentInviteLinksError,
      spentInviteLinksResult,
      oldEventsError,
      oldEventsDeleted,
      signupAnswersError,
      signupAnswersDeleted,
      clientsError,
      clientsDeleted,
      polishTerminalReminderError,
      polishTerminalReminderResult,
      failedSteps,
      revokeFailures,
      ok,
    },
    status: ok ? 200 : 500,
  };
}
