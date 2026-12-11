import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";

import { recordMonthlyReportRunInDatabase } from "@/db/business-operation-jobs";
import { getDatabase } from "@/db/client";
import { findMonthlySalesReportRunByKeyFromDatabase } from "@/db/monthly-report-run-records";
import { invoices, purchases } from "@/db/schema";
import { getCanonicalSucceededStripeEvents } from "@/db/stripe-sales";
import {
  ACCOUNTING_TIME_ZONE,
  getAccountingCalendarDateValue,
  getAccountingCalendarDay,
  getAccountingMonthRange,
  getAccountingMonthValue,
  getPreviousAccountingMonthValue,
  parseAccountingMonthValue,
} from "@/lib/accounting-month";
import { ERASED_PERSON_NAME } from "@/lib/admin/person-key";
import {
  enqueueMonthlyReportDelivery,
  processBusinessOperationOutboxJob,
} from "@/lib/business-operation-outbox";
import { formatEmailDate } from "@/lib/email/dates";
import { getAdminPurchaseLine } from "@/lib/sellable-products-localization";

import {
  compareSaleRecords,
  generateMonthlySalesReportContent,
  type MonthlySalesReportSaleRecord,
} from "./monthly-sales-report-csv";

const MONTHLY_SALES_REPORT_FAMILY = "monthly_sales";
const MONTHLY_SALES_REPORT_RECIPIENT = process.env.RESEND_REPLY_TO?.trim() ?? "";
const pendingMonthlySalesReportRuns = new Map<
  string,
  Promise<MonthlySalesReportRunResult>
>();

export type MonthlySalesReportPeriod = {
  endUtcIso: string;
  key: string;
  month: string;
  startUtcIso: string;
};

export type MonthlySalesReportRunResult = {
  csv: string;
  deliveredAtUtc: string | null;
  deliveredTo: string;
  endUtcIso: string;
  generatedAtUtc: string;
  isAlreadyDelivered: boolean;
  month: string;
  rowCount: number;
  sha256: string;
  skippedReason: "already_delivered" | "empty" | null;
  startUtcIso: string;
  status: "sent" | "skipped" | "failed";
};
export type MonthlySalesReportDeliveryResponse = Omit<MonthlySalesReportRunResult, "csv">;
type ExistingMonthlySalesReportRun = NonNullable<
  Awaited<ReturnType<typeof findMonthlySalesReportRunByKeyFromDatabase>>
>;

const capitalizeFirstLetter = (value: string) =>
  `${value[0]?.toUpperCase() ?? ""}${value.slice(1)}`;

export const parseReportMonth = parseAccountingMonthValue;

export const formatReportMonthLabel = (monthValue: string) => {
  const parsedReportMonth = parseReportMonth(monthValue);

  if (!parsedReportMonth) {
    return monthValue;
  }

  const formatter = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    timeZone: ACCOUNTING_TIME_ZONE,
    year: "numeric",
  });
  const date = new Date(
    Date.UTC(parsedReportMonth.year, parsedReportMonth.month - 1, 1, 0, 0, 0, 0),
  );
  const label = formatter.format(date);

  return capitalizeFirstLetter(label);
};

export const getMonthlySalesReportPeriod = ({
  referenceDate,
  reportMonth,
}: {
  referenceDate: Date;
  reportMonth?: string;
}) => {
  const parsedReportMonth = reportMonth ? parseReportMonth(reportMonth) : null;

  if (reportMonth && !parsedReportMonth) {
    throw new Error("invalid_monthly_sales_report_month");
  }

  const currentMonthValue = getAccountingMonthValue(referenceDate);
  const selectedMonthValue = parsedReportMonth
    ? `${parsedReportMonth.year}-${String(parsedReportMonth.month).padStart(2, "0")}`
    : currentMonthValue;

  if (selectedMonthValue > currentMonthValue) {
    throw new Error("future_monthly_sales_report_month");
  }

  const monthRange = getAccountingMonthRange(selectedMonthValue);

  if (!monthRange) {
    throw new Error("invalid_monthly_sales_report_month");
  }

  const endDate =
    selectedMonthValue === currentMonthValue ? referenceDate : monthRange.end;
  const endDateValue =
    selectedMonthValue === currentMonthValue
      ? getAccountingCalendarDateValue(referenceDate)
      : monthRange.endDateValue;

  return {
    endUtcIso: endDate.toISOString(),
    key: `${MONTHLY_SALES_REPORT_FAMILY}:${monthRange.startDateValue}:${endDateValue}`,
    month: selectedMonthValue,
    startUtcIso: monthRange.start.toISOString(),
  } satisfies MonthlySalesReportPeriod;
};

const formatReportMonthForSubject = (monthValue: string) =>
  formatReportMonthLabel(monthValue).toLocaleLowerCase("ru-RU");

const formatReportPeriodLabel = ({
  endUtcIso,
  startUtcIso,
}: {
  endUtcIso: string;
  startUtcIso: string;
}) => {
  const startDate = new Date(startUtcIso);
  const endDateExclusive = new Date(endUtcIso);
  const inclusiveEndDate = new Date(endDateExclusive.getTime() - 1);

  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDateExclusive.getTime()) ||
    inclusiveEndDate.getTime() < startDate.getTime()
  ) {
    throw new Error("monthly_sales_report_period_invalid");
  }

  return `${formatEmailDate(startDate, "ru")} - ${formatEmailDate(inclusiveEndDate, "ru")}`;
};

const buildEmailSubject = ({ month }: { month: string }) =>
  `Отчет по продажам за ${formatReportMonthForSubject(month)}`;

const buildAttachmentFilename = (month: string) => `monthly-sales-report-${month}.csv`;

const buildCsvAttachmentContent = (csv: string) =>
  Buffer.from(`\uFEFF${csv}`, "utf8").toString("base64");

const buildEmailText = ({
  periodLabel,
  rowCount,
}: {
  periodLabel: string;
  rowCount: number;
}) =>
  [
    "Отчет по продажам",
    `Период: ${periodLabel}`,
    `Количество продаж: ${rowCount}`,
    "",
    "CSV-файл прикреплен к письму.",
  ].join("\n");

const buildEmailHtml = ({
  periodLabel,
  rowCount,
}: {
  periodLabel: string;
  rowCount: number;
}) =>
  [
    '<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">',
    '<h2 style="margin:0 0 12px">Отчет по продажам</h2>',
    `<p style=\"margin:0 0 8px\"><b>Период:</b> ${periodLabel}</p>`,
    `<p style=\"margin:0 0 16px\"><b>Количество продаж:</b> ${rowCount}</p>`,
    '<p style="margin:0">CSV-файл прикреплен к письму.</p>',
    "</div>",
  ].join("");

const buildEmailPayload = ({
  csv,
  endUtcIso,
  month,
  rowCount,
  startUtcIso,
}: {
  csv: string;
  endUtcIso: string;
  month: string;
  rowCount: number;
  startUtcIso: string;
}) => {
  const periodLabel = formatReportPeriodLabel({
    endUtcIso,
    startUtcIso,
  });

  return {
    attachments: [
      {
        content: buildCsvAttachmentContent(csv),
        filename: buildAttachmentFilename(month),
      },
    ],
    html: buildEmailHtml({
      periodLabel,
      rowCount,
    }),
    subject: buildEmailSubject({
      month,
    }),
    text: buildEmailText({
      periodLabel,
      rowCount,
    }),
  };
};

const buildAlreadyDeliveredMonthlySalesReportResult = ({
  existingRun,
  generatedAtUtc,
  period,
}: {
  existingRun: ExistingMonthlySalesReportRun;
  generatedAtUtc: string;
  period: MonthlySalesReportPeriod;
}) => ({
  csv: "",
  deliveredAtUtc: existingRun.delivered_at_utc || null,
  deliveredTo: existingRun.delivered_to,
  endUtcIso: period.endUtcIso,
  generatedAtUtc,
  isAlreadyDelivered: true,
  month: period.month,
  rowCount: Number.parseInt(existingRun.row_count, 10) || 0,
  sha256: existingRun.csv_sha256,
  skippedReason: "already_delivered" as const,
  startUtcIso: period.startUtcIso,
  status: "skipped" as const,
});

const buildEmptyMonthlySalesReportResult = ({
  csv,
  generatedAtUtc,
  period,
  reportRecipient,
  rowCount,
  sha256,
}: {
  csv: string;
  generatedAtUtc: string;
  period: MonthlySalesReportPeriod;
  reportRecipient: string;
  rowCount: number;
  sha256: string;
}) => ({
  csv,
  deliveredAtUtc: null,
  deliveredTo: reportRecipient,
  endUtcIso: period.endUtcIso,
  generatedAtUtc,
  isAlreadyDelivered: false,
  month: period.month,
  rowCount,
  sha256,
  skippedReason: "empty" as const,
  startUtcIso: period.startUtcIso,
  status: "skipped" as const,
});

const buildSentMonthlySalesReportResult = ({
  csv,
  generatedAtUtc,
  period,
  referenceDate,
  reportRecipient,
  rowCount,
  sha256,
}: {
  csv: string;
  generatedAtUtc: string;
  period: MonthlySalesReportPeriod;
  referenceDate: Date;
  reportRecipient: string;
  rowCount: number;
  sha256: string;
}) => ({
  csv,
  deliveredAtUtc: referenceDate.toISOString(),
  deliveredTo: reportRecipient,
  endUtcIso: period.endUtcIso,
  generatedAtUtc,
  isAlreadyDelivered: false,
  month: period.month,
  rowCount,
  sha256,
  skippedReason: null,
  startUtcIso: period.startUtcIso,
  status: "sent" as const,
});

const MONTHLY_SALES_REPORT_LAST_TRY_DAY = 3;

export const getScheduledMonthlySalesReportPeriod = (
  date: Date,
): MonthlySalesReportPeriod | null => {
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  // The 1st, with the 2nd and 3rd as catch-up nights: a report already sent is not
  // sent again, one that failed (missing Stripe data) is tried the next night.
  if (getAccountingCalendarDay(date) > MONTHLY_SALES_REPORT_LAST_TRY_DAY) {
    return null;
  }

  const previousMonth = getPreviousAccountingMonthValue(getAccountingMonthValue(date));

  if (!previousMonth) {
    throw new Error("invalid_previous_accounting_month");
  }

  return getMonthlySalesReportPeriod({
    referenceDate: date,
    reportMonth: previousMonth,
  });
};

const listSucceededSaleRecordsFromDatabaseInUtcRange = async ({
  endUtcIsoExclusive,
  startUtcIso,
}: {
  endUtcIsoExclusive: string;
  startUtcIso: string;
}): Promise<MonthlySalesReportSaleRecord[]> => {
  const startDate = new Date(startUtcIso);
  const endDate = new Date(endUtcIsoExclusive);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return [];
  }

  const db = getDatabase();
  const canonicalSucceededEvents = getCanonicalSucceededStripeEvents();
  const saleTimestamp = canonicalSucceededEvents.saleTimestamp;
  const rows = await db
    .select({
      amountMinor: purchases.amountMinor,
      currency: purchases.currency,
      buyerEmailSnapshot: invoices.buyerEmailSnapshot,
      buyerNameSnapshot: invoices.buyerNameSnapshot,
      customerCountrySnapshot: purchases.customerCountrySnapshot,
      customerEmailSnapshot: purchases.customerEmailSnapshot,
      customerFullNameSnapshot: purchases.customerFullNameSnapshot,
      invoiceNumber: invoices.invoiceNumber,
      offerExternalId: purchases.offerExternalId,
      offerLabelSnapshot: purchases.offerLabelSnapshot,
      paymentIntentId: purchases.paymentIntentId,
      productTitleSnapshot: purchases.productTitleSnapshot,
      purchaseItemSnapshot: purchases.purchaseItemSnapshot,
      settlementAmountMinor: purchases.settlementAmountMinor,
      settlementCurrency: purchases.settlementCurrency,
      saleTimestamp,
      stripeBalanceTransactionId: purchases.stripeBalanceTransactionId,
      stripeFeeAmountMinor: purchases.stripeFeeAmountMinor,
      stripeNetAmountMinor: purchases.stripeNetAmountMinor,
    })
    .from(purchases)
    .leftJoin(invoices, eq(invoices.purchaseId, purchases.id))
    .innerJoin(
      canonicalSucceededEvents,
      eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
    )
    .where(
      and(
        eq(purchases.outcome, "succeeded"),
        eq(purchases.source, "stripe"),
        sql`${saleTimestamp} >= ${startDate.toISOString()}::timestamptz`,
        sql`${saleTimestamp} < ${endDate.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(saleTimestamp), asc(purchases.paymentIntentId));

  return rows
    .map((row) => ({
      amountMinor: String(row.amountMinor),
      currency: row.currency,
      customerCountry: row.customerCountrySnapshot ?? "",
      // A buyer erased at their request is still named by the invoice, which the law keeps.
      customerEmail: row.customerEmailSnapshot ?? row.buyerEmailSnapshot ?? "",
      customerFullName:
        (row.customerFullNameSnapshot === ERASED_PERSON_NAME
          ? row.buyerNameSnapshot
          : row.customerFullNameSnapshot) ?? "",
      invoiceNumber: row.invoiceNumber ?? "",
      paymentIntentId: row.paymentIntentId,
      // One English name per offer, whatever language the buyer used.
      purchaseItem:
        (row.offerExternalId ? getAdminPurchaseLine(row.offerExternalId, "en") : null) ??
        row.purchaseItemSnapshot ??
        row.productTitleSnapshot ??
        row.offerLabelSnapshot ??
        "",
      saleTimestampIso: row.saleTimestamp?.toISOString() ?? "",
      settlementAmountMinor:
        row.settlementAmountMinor === null ? "" : String(row.settlementAmountMinor),
      settlementCurrency: row.settlementCurrency ?? "",
      stripeBalanceTransactionId: row.stripeBalanceTransactionId ?? "",
      stripeFeeAmountMinor:
        row.stripeFeeAmountMinor === null ? "" : String(row.stripeFeeAmountMinor),
      stripeNetAmountMinor:
        row.stripeNetAmountMinor === null ? "" : String(row.stripeNetAmountMinor),
    }))
    .sort(compareSaleRecords);
};

export const generateMonthlySalesReportCsvForMonth = async ({
  referenceDate = new Date(),
  reportMonth,
}: {
  referenceDate?: Date;
  reportMonth: string;
}) => {
  const period = getMonthlySalesReportPeriod({ referenceDate, reportMonth });
  const saleRecords = await listSucceededSaleRecordsFromDatabaseInUtcRange({
    endUtcIsoExclusive: period.endUtcIso,
    startUtcIso: period.startUtcIso,
  });
  const { csv, rowCount, sha256 } = generateMonthlySalesReportContent(saleRecords);

  return {
    csv,
    filename: buildAttachmentFilename(period.month),
    month: period.month,
    rowCount,
    sha256,
  };
};

export const toMonthlySalesReportDeliveryResponse = (
  result: MonthlySalesReportRunResult,
): MonthlySalesReportDeliveryResponse => ({
  deliveredAtUtc: result.deliveredAtUtc,
  deliveredTo: result.deliveredTo,
  endUtcIso: result.endUtcIso,
  generatedAtUtc: result.generatedAtUtc,
  isAlreadyDelivered: result.isAlreadyDelivered,
  month: result.month,
  rowCount: result.rowCount,
  sha256: result.sha256,
  skippedReason: result.skippedReason,
  startUtcIso: result.startUtcIso,
  status: result.status,
});

const generateAndDeliverMonthlySalesReportInternal = async ({
  force,
  generatedAtUtc,
  period,
  referenceDate,
  reportRecipient,
}: {
  force: boolean;
  generatedAtUtc: string;
  period: MonthlySalesReportPeriod;
  referenceDate: Date;
  reportRecipient: string;
}) => {
  const existingRun = await findMonthlySalesReportRunByKeyFromDatabase(period.key);

  if (!force && existingRun?.delivery_status === "sent") {
    return buildAlreadyDeliveredMonthlySalesReportResult({
      existingRun,
      generatedAtUtc,
      period,
    });
  }

  const saleRecords = await listSucceededSaleRecordsFromDatabaseInUtcRange({
    endUtcIsoExclusive: period.endUtcIso,
    startUtcIso: period.startUtcIso,
  });
  const { csv, rowCount, sha256 } = generateMonthlySalesReportContent(saleRecords);

  if (rowCount === 0) {
    await recordMonthlyReportRunInDatabase({
      csvSha256: sha256,
      deliveredAtUtc: null,
      deliveredTo: reportRecipient,
      deliveryStatus: "skipped",
      generatedAtUtc: new Date(generatedAtUtc),
      periodEndUtc: new Date(period.endUtcIso),
      periodStartUtc: new Date(period.startUtcIso),
      reportFamily: MONTHLY_SALES_REPORT_FAMILY,
      reportKey: period.key,
      rowCount,
    });

    return buildEmptyMonthlySalesReportResult({
      csv,
      generatedAtUtc,
      period,
      reportRecipient,
      rowCount,
      sha256,
    });
  }

  const { attachments, html, subject, text } = buildEmailPayload({
    csv,
    endUtcIso: period.endUtcIso,
    month: period.month,
    rowCount,
    startUtcIso: period.startUtcIso,
  });
  const deduplicationKey = force
    ? `monthly-report:${period.key}:force:${randomUUID()}`
    : `monthly-report:${period.key}:${sha256}`;

  await enqueueMonthlyReportDelivery({
    deduplicationKey,
    email: {
      attachments,
      html,
      subject,
      text,
      to: reportRecipient,
    },
    force,
    report: {
      csvSha256: sha256,
      deliveredAtUtc: referenceDate.toISOString(),
      deliveredTo: reportRecipient,
      generatedAtUtc,
      periodEndUtc: period.endUtcIso,
      periodStartUtc: period.startUtcIso,
      reportFamily: MONTHLY_SALES_REPORT_FAMILY,
      reportKey: period.key,
      rowCount,
    },
  });

  const delivery = await processBusinessOperationOutboxJob(deduplicationKey);

  if (delivery.status === "retry" || delivery.status === "dead_letter") {
    throw delivery.error;
  }

  if (delivery.status === "empty") {
    const completedRun = await findMonthlySalesReportRunByKeyFromDatabase(period.key);

    if (completedRun?.delivery_status !== "sent") {
      throw new Error("monthly_sales_report_delivery_in_progress");
    }
  }

  return buildSentMonthlySalesReportResult({
    csv,
    generatedAtUtc,
    period,
    referenceDate,
    reportRecipient,
    rowCount,
    sha256,
  });
};

export const generateAndDeliverMonthlySalesReport = async ({
  force = false,
  referenceDate = new Date(),
  reportMonth,
}: {
  force?: boolean;
  referenceDate?: Date;
  reportMonth?: string;
}) => {
  const reportRecipient = MONTHLY_SALES_REPORT_RECIPIENT;
  const generatedAtUtc = referenceDate.toISOString();
  const period = getMonthlySalesReportPeriod({
    referenceDate,
    reportMonth,
  });

  if (!reportRecipient) {
    throw new Error("missing_monthly_sales_report_recipient");
  }

  const pendingRun = pendingMonthlySalesReportRuns.get(period.key);

  if (pendingRun) {
    return pendingRun;
  }

  const reportRunPromise = generateAndDeliverMonthlySalesReportInternal({
    force,
    generatedAtUtc,
    period,
    referenceDate,
    reportRecipient,
  }).finally(() => {
    pendingMonthlySalesReportRuns.delete(period.key);
  });

  pendingMonthlySalesReportRuns.set(period.key, reportRunPromise);

  return reportRunPromise;
};

export {
  generateMonthlySalesReportContent,
  type MonthlySalesReportSaleRecord,
} from "./monthly-sales-report-csv";
