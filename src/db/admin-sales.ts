import { and, desc, eq, ilike, isNull, or, sql, type SQLWrapper } from "drizzle-orm";

import {
  ACCOUNTING_TIME_ZONE,
  getAccountingMonthRange,
  getAccountingMonthValue,
  getPreviousAccountingMonthValue,
} from "@/lib/accounting-month";
import { PURCHASES_LIST_LIMIT } from "@/lib/admin/purchases-list";
import { escapeLikePattern, toAdminSearchTokens } from "@/lib/admin/search-tokens";
import { formatMinorAmount } from "@/lib/minor-amount";
import { getAdminPurchaseLine } from "@/lib/sellable-products-localization";

import { getDatabase } from "./client";
import {
  isPolishPurchaseCountry,
  POLISH_TERMINAL_RECORDED_KIND,
} from "./polish-terminal-sales";
import {
  customers,
  invoices,
  productOffers,
  products,
  purchases,
  purchaseSideEffects,
  telegramUserBindings,
} from "./schema";
import {
  getCanonicalSucceededStripeEvents,
  stripeFinancialDataComplete as stripeFinancialDataCompletePredicate,
} from "./stripe-sales";

const PRODUCT_BREAKDOWN_LIMIT = 8;

type ProductBreakdownRow = {
  eurTotalMinor: number;
  itemTitle: string;
  plnTotalMinor: number;
  salesCount: number;
};

/** Rows of one offer may carry different legacy snapshots; one name is one row. */
const mergeProductRowsByTitle = (rows: ProductBreakdownRow[]) => {
  const merged = new Map<string, ProductBreakdownRow>();

  for (const row of rows) {
    const current = merged.get(row.itemTitle);

    merged.set(
      row.itemTitle,
      current
        ? {
            eurTotalMinor: current.eurTotalMinor + row.eurTotalMinor,
            itemTitle: row.itemTitle,
            plnTotalMinor: current.plnTotalMinor + row.plnTotalMinor,
            salesCount: current.salesCount + row.salesCount,
          }
        : row,
    );
  }

  return [...merged.values()].sort(
    (left, right) =>
      right.salesCount - left.salesCount ||
      right.plnTotalMinor +
        right.eurTotalMinor -
        (left.plnTotalMinor + left.eurTotalMinor),
  );
};

type PurchaseOutcome = typeof purchases.$inferSelect.outcome;

export type AdminPurchaseListEntry = {
  amountLabel: string;
  customerEmail: string;
  /** The buyer's client record, "" without one: their name opens the card. */
  customerId: string;
  /** Instagram without "@": asked at this checkout or known for the customer. */
  customerInstagram: string;
  customerName: string;
  /** Telegram without "@": from the customer's latest chat join, else typed at this checkout. */
  customerTelegram: string;
  invoiceNumber: string;
  /** A payment through an invitation's pay link: «Оплата приглашения, поток 3.0»; "" else. */
  invitationNote: string;
  isPolish: boolean;
  outcome: PurchaseOutcome;
  paymentIntentId: string;
  purchaseItem: string;
  soldAtIso: string;
  terminalRecordedAtIso: string;
};

export type AdminPurchasesSummary = {
  eurTotalLabel: string;
  eurTotalMinor: number;
  failedAttempts: number;
  feeTotalLabel: string;
  feeTotalMinor: number | null;
  grossTotalLabel: string;
  grossTotalMinor: number | null;
  monthValue: string;
  netTotalLabel: string;
  netTotalMinor: number | null;
  plnTotalLabel: string;
  plnTotalMinor: number;
  salesCount: number;
  settledCount: number;
  stripeFinancialDataComplete: boolean;
  unconfirmedSalesCount: number;
};

export type AdminPurchasesPreviousSummary = {
  eurTotalMinor: number;
  grossTotalMinor: number | null;
  monthValue: string;
  netTotalMinor: number | null;
  plnTotalMinor: number;
  salesCount: number;
  stripeFinancialDataComplete: boolean;
};

export type AdminProductBreakdownEntry = {
  amountLabels: string[];
  itemTitle: string;
  salesCount: number;
};

/**
 * One search word, found anywhere the owner would look a person or a purchase up:
 * name, email, Instagram, Telegram (asked at checkout or the joined account),
 * what was bought, the payment or the invoice number.
 */
const matchesPurchaseSearchWord = (word: string) => {
  const pattern = `%${escapeLikePattern(word)}%`;

  return or(
    ilike(purchases.customerFullNameSnapshot, pattern),
    ilike(purchases.customerEmailSnapshot, pattern),
    ilike(purchases.customerInstagramUsernameSnapshot, pattern),
    ilike(customers.instagramUsername, pattern),
    ilike(purchases.customerTelegramUsernameSnapshot, pattern),
    ilike(customers.telegramUsername, pattern),
    sql`EXISTS (
      SELECT 1 FROM ${telegramUserBindings}
      WHERE ${telegramUserBindings.purchaseId} = ${purchases.id}
        AND ${telegramUserBindings.telegramUsername} ILIKE ${pattern}
    )`,
    ilike(products.title, pattern),
    ilike(productOffers.label, pattern),
    ilike(purchases.purchaseItemSnapshot, pattern),
    ilike(purchases.productTitleSnapshot, pattern),
    ilike(purchases.paymentIntentId, pattern),
    ilike(invoices.invoiceNumber, pattern),
  );
};

// Snapshots keep whatever language the buyer checked out in, so grouping by
// them splits one offer into per-language rows. The catalogue title and offer
// label are the canonical Russian names; snapshots remain the fallback for
// legacy purchases that predate the catalogue link.
const productItemColumn = sql<string>`COALESCE(
  ${products.title} || COALESCE(' — ' || NULLIF(BTRIM(${productOffers.label}), ''), ''),
  NULLIF(BTRIM(${purchases.purchaseItemSnapshot}), ''),
  NULLIF(BTRIM(${purchases.productTitleSnapshot}), ''),
  NULLIF(BTRIM(${purchases.offerLabelSnapshot}), ''),
  'Без названия'
)`;
// Known offers are named by the code catalogue ("Разбор «Her Lies» · Без
// куратора"); the column above stays the name for anything it does not know.
const offerKeyColumn = sql<string>`COALESCE(${productOffers.externalOfferId}, ${purchases.offerExternalId}, '')`;
const getItemTitle = (offerKey: string, fallbackTitle: string) =>
  (offerKey ? getAdminPurchaseLine(offerKey) : null) ?? fallbackTitle;

const parseMinorTotal = (value: string | number | null | undefined) => {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);

  if (!Number.isSafeInteger(parsed)) {
    throw new Error("admin_sales_money_total_out_of_range");
  }

  return parsed;
};

// These are the same half-open Europe/Warsaw accounting ranges used by the
// monthly report. ISO strings need an explicit cast when a raw SQL expression
// is compared because the driver cannot infer a Date parameter type from it.
const timestampWithinRange = (
  timestamp: SQLWrapper,
  monthRange: { end: Date; start: Date },
) => [
  sql`${timestamp} >= ${monthRange.start.toISOString()}::timestamptz`,
  sql`${timestamp} < ${monthRange.end.toISOString()}::timestamptz`,
];

// Distinct sale months come from the same canonical processed Stripe events as
// the CSV, so the selector and the report cannot disagree at month boundaries.
export const listAdminSalesMonths = async (): Promise<string[]> => {
  const db = getDatabase();
  const canonicalSucceededEvents = getCanonicalSucceededStripeEvents();
  const nowIso = new Date().toISOString();
  // Keep one SQL expression for DISTINCT and ORDER BY. Without an alias Drizzle
  // binds the timezone twice, and PostgreSQL no longer considers the ORDER BY
  // expression identical to the selected DISTINCT expression.
  const monthColumn =
    sql<string>`to_char(date_trunc('month', ${canonicalSucceededEvents.saleTimestamp} AT TIME ZONE ${ACCOUNTING_TIME_ZONE}), 'YYYY-MM')`.as(
      "accounting_month",
    );
  const rows = await db
    .selectDistinct({ monthValue: monthColumn })
    .from(purchases)
    .innerJoin(
      canonicalSucceededEvents,
      eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
    )
    .where(
      and(
        eq(purchases.source, "stripe"),
        eq(purchases.outcome, "succeeded"),
        sql`${canonicalSucceededEvents.saleTimestamp} < ${nowIso}::timestamptz`,
      ),
    )
    .orderBy(desc(monthColumn));

  return rows.map((row) => row.monthValue);
};

export const getAdminPurchasesOverview = async ({
  monthValue,
  searchQuery,
}: {
  monthValue: string;
  searchQuery: string;
}): Promise<{
  previousSummary: AdminPurchasesPreviousSummary | null;
  products: AdminProductBreakdownEntry[];
  purchases: AdminPurchaseListEntry[];
  summary: AdminPurchasesSummary;
}> => {
  const db = getDatabase();
  const canonicalSucceededEvents = getCanonicalSucceededStripeEvents();
  const canonicalSoldAtColumn = canonicalSucceededEvents.saleTimestamp;
  // Non-successful attempts have no succeeded event; their operational date is
  // kept only for the attempt counter and purchase journal.
  const attemptAtColumn = sql<Date>`COALESCE(${purchases.succeededAt}, ${purchases.createdAt})`;
  const displayedAtColumn = sql<Date>`COALESCE(
    ${canonicalSoldAtColumn},
    ${purchases.succeededAt},
    ${purchases.createdAt}
  )`;
  const referenceDate = new Date();
  const fullMonthRange = getAccountingMonthRange(monthValue);
  const monthRange =
    fullMonthRange && monthValue === getAccountingMonthValue(referenceDate)
      ? { ...fullMonthRange, end: referenceDate }
      : fullMonthRange;
  const previousMonthValue = getPreviousAccountingMonthValue(monthValue);
  const fullPreviousMonthRange = previousMonthValue
    ? getAccountingMonthRange(previousMonthValue)
    : null;
  // The current month is still running: compare it with the same days of the month
  // before, not with the whole of it.
  const sameMomentLastMonth = new Date(referenceDate);
  sameMomentLastMonth.setMonth(sameMomentLastMonth.getMonth() - 1);
  const previousMonthRange =
    fullPreviousMonthRange && monthRange !== fullMonthRange
      ? {
          ...fullPreviousMonthRange,
          end: new Date(
            Math.min(fullPreviousMonthRange.end.getTime(), sameMomentLastMonth.getTime()),
          ),
        }
      : fullPreviousMonthRange;
  const searchTokens = toAdminSearchTokens(searchQuery);

  // A search spans the whole history; without one the list shows the chosen month.
  const listFilter = searchTokens.length
    ? and(eq(purchases.source, "stripe"), ...searchTokens.map(matchesPurchaseSearchWord))
    : and(
        eq(purchases.source, "stripe"),
        ...(monthRange
          ? [
              or(
                and(
                  eq(purchases.outcome, "succeeded"),
                  ...timestampWithinRange(canonicalSoldAtColumn, monthRange),
                ),
                and(
                  sql`${purchases.outcome} <> 'succeeded'`,
                  ...timestampWithinRange(attemptAtColumn, monthRange),
                ),
              ),
            ]
          : []),
      );

  const [
    listRows,
    summaryRows,
    previousSummaryRows,
    productRows,
    failedAttemptRows,
    unconfirmedSaleRows,
  ] = await Promise.all([
    db
      .select({
        amountMinor: purchases.amountMinor,
        currency: purchases.currency,
        customerEmail: purchases.customerEmailSnapshot,
        customerId: purchases.customerId,
        customerInstagram: sql<
          string | null
        >`COALESCE(${purchases.customerInstagramUsernameSnapshot}, ${customers.instagramUsername})`,
        customerName: purchases.customerFullNameSnapshot,
        // The customer's handle is the one Telegram reported at the latest chat join;
        // the purchase keeps what was typed at its checkout.
        customerTelegram: sql<
          string | null
        >`COALESCE(NULLIF(BTRIM(${customers.telegramUsername}), ''), ${purchases.customerTelegramUsernameSnapshot})`,
        invoiceNumber: invoices.invoiceNumber,
        // The cohort of the invitation a pay-link payment paid for ("" without one).
        invitationCohort: sql<string | null>`(
          SELECT coalesce(cohort.title, '') FROM purchases invitation
          LEFT JOIN online_group_cohorts cohort
            ON cohort.id = invitation.online_group_cohort_id
          WHERE invitation.id = ${purchases.settlesInvitationId}
        )`,
        isPolish: isPolishPurchaseCountry,
        offerKey: offerKeyColumn,
        outcome: purchases.outcome,
        paymentIntentId: purchases.paymentIntentId,
        purchaseItem: productItemColumn,
        soldAt: displayedAtColumn,
        terminalRecordedAt: purchaseSideEffects.sentAt,
      })
      .from(purchases)
      .leftJoin(
        canonicalSucceededEvents,
        eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
      )
      .leftJoin(invoices, eq(invoices.purchaseId, purchases.id))
      .leftJoin(customers, eq(customers.id, purchases.customerId))
      .leftJoin(products, eq(products.id, purchases.productId))
      .leftJoin(productOffers, eq(productOffers.id, purchases.offerId))
      .leftJoin(
        purchaseSideEffects,
        and(
          eq(purchaseSideEffects.purchaseId, purchases.id),
          eq(purchaseSideEffects.kind, POLISH_TERMINAL_RECORDED_KIND),
        ),
      )
      .where(listFilter)
      .orderBy(desc(displayedAtColumn), desc(purchases.paymentIntentId))
      .limit(PURCHASES_LIST_LIMIT),
    monthRange
      ? db
          .select({
            eurTotalMinor: sql<string>`COALESCE(SUM(${purchases.amountMinor}) FILTER (WHERE ${purchases.currency} = 'eur'), 0)::text`,
            feeTotalMinor: sql<string>`COALESCE(SUM(${purchases.stripeFeeAmountMinor}), 0)::text`,
            grossTotalMinor: sql<string>`COALESCE(SUM(${purchases.settlementAmountMinor}), 0)::text`,
            netTotalMinor: sql<string>`COALESCE(SUM(${purchases.stripeNetAmountMinor}), 0)::text`,
            plnTotalMinor: sql<string>`COALESCE(SUM(${purchases.amountMinor}) FILTER (WHERE ${purchases.currency} = 'pln'), 0)::text`,
            salesCount: sql<number>`COUNT(*)::int`,
            settledCount: sql<number>`COUNT(*) FILTER (WHERE ${stripeFinancialDataCompletePredicate})::int`,
          })
          .from(purchases)
          .innerJoin(
            canonicalSucceededEvents,
            eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
          )
          .where(
            and(
              eq(purchases.source, "stripe"),
              eq(purchases.outcome, "succeeded"),
              ...timestampWithinRange(canonicalSoldAtColumn, monthRange),
            ),
          )
      : Promise.resolve([]),
    previousMonthRange
      ? db
          .select({
            eurTotalMinor: sql<string>`COALESCE(SUM(${purchases.amountMinor}) FILTER (WHERE ${purchases.currency} = 'eur'), 0)::text`,
            grossTotalMinor: sql<string>`COALESCE(SUM(${purchases.settlementAmountMinor}), 0)::text`,
            netTotalMinor: sql<string>`COALESCE(SUM(${purchases.stripeNetAmountMinor}), 0)::text`,
            plnTotalMinor: sql<string>`COALESCE(SUM(${purchases.amountMinor}) FILTER (WHERE ${purchases.currency} = 'pln'), 0)::text`,
            salesCount: sql<number>`COUNT(*)::int`,
            settledCount: sql<number>`COUNT(*) FILTER (WHERE ${stripeFinancialDataCompletePredicate})::int`,
          })
          .from(purchases)
          .innerJoin(
            canonicalSucceededEvents,
            eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
          )
          .where(
            and(
              eq(purchases.source, "stripe"),
              eq(purchases.outcome, "succeeded"),
              ...timestampWithinRange(canonicalSoldAtColumn, previousMonthRange),
            ),
          )
      : Promise.resolve([]),
    monthRange
      ? db
          .select({
            eurTotalMinor: sql<string>`COALESCE(SUM(${purchases.amountMinor}) FILTER (WHERE ${purchases.currency} = 'eur'), 0)::text`,
            itemTitle: productItemColumn,
            offerKey: offerKeyColumn,
            plnTotalMinor: sql<string>`COALESCE(SUM(${purchases.amountMinor}) FILTER (WHERE ${purchases.currency} = 'pln'), 0)::text`,
            salesCount: sql<number>`COUNT(*)::int`,
          })
          .from(purchases)
          .innerJoin(
            canonicalSucceededEvents,
            eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
          )
          .leftJoin(products, eq(products.id, purchases.productId))
          .leftJoin(productOffers, eq(productOffers.id, purchases.offerId))
          .where(
            and(
              eq(purchases.source, "stripe"),
              eq(purchases.outcome, "succeeded"),
              ...timestampWithinRange(canonicalSoldAtColumn, monthRange),
            ),
          )
          .groupBy(offerKeyColumn, productItemColumn)
          .orderBy(desc(sql`COUNT(*)`), desc(sql`SUM(${purchases.amountMinor})`))
      : Promise.resolve([]),
    monthRange
      ? db
          .select({
            count: sql<number>`COUNT(*)::int`,
          })
          .from(purchases)
          .where(
            and(
              eq(purchases.source, "stripe"),
              sql`${purchases.outcome} IN ('failed', 'canceled')`,
              ...timestampWithinRange(attemptAtColumn, monthRange),
            ),
          )
      : Promise.resolve([]),
    monthRange
      ? db
          .select({
            count: sql<number>`COUNT(*)::int`,
          })
          .from(purchases)
          .leftJoin(
            canonicalSucceededEvents,
            eq(canonicalSucceededEvents.paymentIntentId, purchases.paymentIntentId),
          )
          .where(
            and(
              eq(purchases.source, "stripe"),
              eq(purchases.outcome, "succeeded"),
              isNull(canonicalSucceededEvents.paymentIntentId),
              ...timestampWithinRange(attemptAtColumn, monthRange),
            ),
          )
      : Promise.resolve([]),
  ]);

  const summaryRow = summaryRows[0];
  const previousSummaryRow = previousSummaryRows[0];
  const salesCount = summaryRow?.salesCount ?? 0;
  const settledCount = summaryRow?.settledCount ?? 0;
  const stripeFinancialDataComplete = settledCount === salesCount;
  const grossTotalMinor = stripeFinancialDataComplete
    ? parseMinorTotal(summaryRow?.grossTotalMinor)
    : null;
  const feeTotalMinor = stripeFinancialDataComplete
    ? parseMinorTotal(summaryRow?.feeTotalMinor)
    : null;
  const netTotalMinor = stripeFinancialDataComplete
    ? parseMinorTotal(summaryRow?.netTotalMinor)
    : null;

  if (
    grossTotalMinor !== null &&
    feeTotalMinor !== null &&
    netTotalMinor !== null &&
    grossTotalMinor !== feeTotalMinor + netTotalMinor
  ) {
    throw new Error("admin_sales_stripe_totals_inconsistent");
  }

  const previousSalesCount = previousSummaryRow?.salesCount ?? 0;
  const previousStripeFinancialDataComplete =
    (previousSummaryRow?.settledCount ?? 0) === previousSalesCount;

  return {
    previousSummary:
      previousMonthValue && previousSummaryRow
        ? {
            eurTotalMinor: parseMinorTotal(previousSummaryRow.eurTotalMinor),
            grossTotalMinor: previousStripeFinancialDataComplete
              ? parseMinorTotal(previousSummaryRow.grossTotalMinor)
              : null,
            monthValue: previousMonthValue,
            netTotalMinor: previousStripeFinancialDataComplete
              ? parseMinorTotal(previousSummaryRow.netTotalMinor)
              : null,
            plnTotalMinor: parseMinorTotal(previousSummaryRow.plnTotalMinor),
            salesCount: previousSalesCount,
            stripeFinancialDataComplete: previousStripeFinancialDataComplete,
          }
        : null,
    products: mergeProductRowsByTitle(
      productRows.map((row) => ({
        eurTotalMinor: parseMinorTotal(row.eurTotalMinor),
        itemTitle: getItemTitle(row.offerKey, row.itemTitle),
        plnTotalMinor: parseMinorTotal(row.plnTotalMinor),
        salesCount: row.salesCount,
      })),
    )
      .slice(0, PRODUCT_BREAKDOWN_LIMIT)
      .map(({ eurTotalMinor, itemTitle, plnTotalMinor, salesCount }) => ({
        amountLabels: [
          ...(plnTotalMinor > 0 ? [formatMinorAmount(plnTotalMinor, "pln")] : []),
          ...(eurTotalMinor > 0 ? [formatMinorAmount(eurTotalMinor, "eur")] : []),
        ],
        itemTitle,
        salesCount,
      })),
    purchases: listRows.map((row) => ({
      amountLabel: formatMinorAmount(row.amountMinor, row.currency),
      customerEmail: row.customerEmail ?? "",
      customerId: row.customerId ?? "",
      customerInstagram: row.customerInstagram ?? "",
      customerName: row.customerName ?? "",
      customerTelegram: (row.customerTelegram ?? "").replace(/^@+/u, ""),
      invoiceNumber: row.invoiceNumber ?? "",
      invitationNote:
        row.invitationCohort === null
          ? ""
          : row.invitationCohort
            ? `Оплата приглашения, поток ${row.invitationCohort}`
            : "Оплата приглашения",
      isPolish: row.isPolish,
      outcome: row.outcome,
      paymentIntentId: row.paymentIntentId,
      purchaseItem: getItemTitle(row.offerKey, row.purchaseItem),
      soldAtIso: new Date(row.soldAt).toISOString(),
      terminalRecordedAtIso: row.terminalRecordedAt?.toISOString() ?? "",
    })),
    summary: {
      eurTotalLabel: formatMinorAmount(parseMinorTotal(summaryRow?.eurTotalMinor), "eur"),
      eurTotalMinor: parseMinorTotal(summaryRow?.eurTotalMinor),
      failedAttempts: failedAttemptRows[0]?.count ?? 0,
      feeTotalLabel:
        feeTotalMinor === null ? "" : formatMinorAmount(feeTotalMinor, "pln"),
      feeTotalMinor,
      grossTotalLabel:
        grossTotalMinor === null ? "" : formatMinorAmount(grossTotalMinor, "pln"),
      grossTotalMinor,
      monthValue,
      netTotalLabel:
        netTotalMinor === null ? "" : formatMinorAmount(netTotalMinor, "pln"),
      netTotalMinor,
      plnTotalLabel: formatMinorAmount(parseMinorTotal(summaryRow?.plnTotalMinor), "pln"),
      plnTotalMinor: parseMinorTotal(summaryRow?.plnTotalMinor),
      salesCount,
      settledCount,
      stripeFinancialDataComplete,
      unconfirmedSalesCount: unconfirmedSaleRows[0]?.count ?? 0,
    },
  };
};

/** A sale found by the search in the top bar. */
export type PurchaseSearchResult = {
  amountLabel: string;
  atIso: string;
  customerName: string;
  invoiceNumber: string;
  paymentIntentId: string;
  title: string;
};

/** Paid sales by the same words as the list in «Покупки», the newest first. */
export const searchPurchases = async (
  query: string,
  limit: number,
): Promise<PurchaseSearchResult[]> => {
  const tokens = toAdminSearchTokens(query);
  if (tokens.length === 0) return [];
  const paidAt = sql<string>`COALESCE(${purchases.succeededAt}, ${purchases.firstSeenAt})`;

  const rows = await getDatabase()
    .select({
      amountMinor: purchases.amountMinor,
      currency: purchases.currency,
      customerName: purchases.customerFullNameSnapshot,
      invoiceNumber: invoices.invoiceNumber,
      item: productItemColumn,
      offerKey: offerKeyColumn,
      paidAt,
      paymentIntentId: purchases.paymentIntentId,
    })
    .from(purchases)
    .leftJoin(invoices, eq(invoices.purchaseId, purchases.id))
    .leftJoin(customers, eq(customers.id, purchases.customerId))
    .leftJoin(products, eq(products.id, purchases.productId))
    .leftJoin(productOffers, eq(productOffers.id, purchases.offerId))
    .where(
      and(
        eq(purchases.source, "stripe"),
        eq(purchases.outcome, "succeeded"),
        ...tokens.map(matchesPurchaseSearchWord),
      ),
    )
    .orderBy(desc(paidAt), desc(purchases.paymentIntentId))
    .limit(limit);

  return rows.map((row) => ({
    amountLabel: formatMinorAmount(row.amountMinor, row.currency),
    atIso: new Date(row.paidAt).toISOString(),
    customerName: row.customerName ?? "",
    invoiceNumber: row.invoiceNumber ?? "",
    paymentIntentId: row.paymentIntentId,
    title: getItemTitle(row.offerKey, row.item),
  }));
};
