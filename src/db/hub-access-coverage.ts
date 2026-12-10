import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  or,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  type HubAccessRight,
  isHubAccessRightActive,
} from "@/lib/inspiration-hub/access-state";
import { addWarsawCalendarDays } from "@/lib/inspiration-hub/calendar";
import { DAY_MS } from "@/lib/time";

import {
  accessEntitlements,
  inspirationHubSettings,
  onlineGroupCohorts,
  purchases,
} from "./schema";
import type { DatabaseExecutor } from "./transaction";

const HUB_ACCESS_KEYS = ["inspiration-hub", "inspiration-hub-bridge"];
const FINISHED_STATUSES: ("expired" | "revoked")[] = ["expired", "revoked"];

// HUB-D24: after the Hub included in Plus ends, removal waits 7 calendar days so a
// member who renews Plus in time never leaves the Hub.
const PLUS_HUB_REMOVAL_GRACE_DAYS = 7;

/** The moment a right stops keeping its owner in the Hub chat. */
function getRemovalBoundary(right: HubAccessRight): Date | null {
  if (right.sourceKind === "online_group" && right.expiresAt !== null) {
    return addWarsawCalendarDays(right.expiresAt, PLUS_HUB_REMOVAL_GRACE_DAYS);
  }
  return right.expiresAt;
}

/**
 * When the Hub included in Plus starts keeping its member (owner, 2026-12-10): at
 * payment, as HUB-D49 opens it with the invite, so a member whose own Hub period
 * ends before the cohort starts is not removed in between. An admin invitation has
 * no payment time and counts from its creation. Paid after the start, the cohort
 * start (HUB-D33, read from the cohort) already covers it.
 */
function getPlusHubCoverageStart(right: {
  purchaseFirstSeenAt: Date;
  purchasePaidAt: Date | null;
  rightCohortStartsAt: Date | null;
  startsAt: Date | null;
}): Date | null {
  const cohortStart = right.rightCohortStartsAt ?? right.startsAt;
  const paidAt = right.purchasePaidAt ?? right.purchaseFirstSeenAt;
  return cohortStart === null || paidAt < cohortStart ? paidAt : cohortStart;
}

export type HubAccessCoverage = {
  hasActiveRight: boolean;
  stalledEntitlementIds: string[];
};

export type EndedHubAccessRight = {
  entitlementId: string;
  paymentIntentId: string;
  telegramUserId: string | null;
  chatId: string | null;
};

// К5: a Hub purchase whose owner is still unknown after this long needs a person.
const OWNERLESS_PURCHASE_REPORT_AFTER_MS = 3 * DAY_MS;

// A paid, unrevoked Hub right of the period model. Legacy rows (no source_kind)
// keep their binding-based expiry and never match here.
const isUsableHubRight = and(
  isNotNull(accessEntitlements.sourceKind),
  inArray(accessEntitlements.accessKey, HUB_ACCESS_KEYS),
  isNull(accessEntitlements.revokedAt),
  ne(accessEntitlements.status, "revoked"),
  eq(purchases.outcome, "succeeded"),
);

export async function findInspirationHubChatId(
  database: DatabaseExecutor,
): Promise<string | null> {
  const [settings] = await database
    .select({ chatId: inspirationHubSettings.telegramChatId })
    .from(inspirationHubSettings)
    .limit(1);

  return settings?.chatId ?? null;
}

/**
 * Lists classified Hub rights whose end has passed and that are not marked yet.
 * Owner and chat fall back to the purchase owner and the shared Hub chat.
 */
export async function listEndedHubAccessRights(
  database: DatabaseExecutor,
  { checkedAt, hubChatId }: { checkedAt: Date; hubChatId: string | null },
): Promise<EndedHubAccessRight[]> {
  const rows = await database
    .select({
      entitlementId: accessEntitlements.id,
      paymentIntentId: purchases.paymentIntentId,
      sourceKind: accessEntitlements.sourceKind,
      periodStartMode: accessEntitlements.periodStartMode,
      startsAt: accessEntitlements.startsAt,
      expiresAt: accessEntitlements.expiresAt,
      entitlementTelegramUserId: accessEntitlements.telegramUserId,
      purchaseTelegramUserId: purchases.telegramUserId,
      telegramChatId: accessEntitlements.telegramChatId,
    })
    .from(accessEntitlements)
    .innerJoin(purchases, eq(accessEntitlements.purchaseId, purchases.id))
    .where(
      and(
        isUsableHubRight,
        lte(accessEntitlements.expiresAt, checkedAt),
        notInArray(accessEntitlements.status, FINISHED_STATUSES),
      ),
    );

  return rows
    .filter((row) => {
      if (row.sourceKind === null) return false;
      const boundary = getRemovalBoundary({ ...row, sourceKind: row.sourceKind });
      return boundary !== null && boundary.getTime() <= checkedAt.getTime();
    })
    .map((row) => ({
      entitlementId: row.entitlementId,
      paymentIntentId: row.paymentIntentId,
      telegramUserId: row.entitlementTelegramUserId ?? row.purchaseTelegramUserId,
      chatId: row.telegramChatId ?? hubChatId,
    }));
}

/** К6: standalone rights exist, so the shared Hub chat must be configured. */
export async function hasUnfinishedStandaloneHubRight(
  database: DatabaseExecutor,
): Promise<boolean> {
  const [right] = await database
    .select({ id: accessEntitlements.id })
    .from(accessEntitlements)
    .innerJoin(purchases, eq(accessEntitlements.purchaseId, purchases.id))
    .where(
      and(
        isUsableHubRight,
        eq(accessEntitlements.sourceKind, "standalone_hub"),
        notInArray(accessEntitlements.status, FINISHED_STATUSES),
      ),
    )
    .limit(1);

  return right !== undefined;
}

/**
 * К5: paid Hub periods still running whose buyer has not been identified for three
 * days: no join came and no earlier binding named them, so the cron could never
 * remove them. Ended ones are reported by the expiry run itself.
 */
export async function listOwnerlessHubPurchases(
  database: DatabaseExecutor,
  { checkedAt }: { checkedAt: Date },
): Promise<string[]> {
  const rows = await database
    .select({ paymentIntentId: purchases.paymentIntentId })
    .from(accessEntitlements)
    .innerJoin(purchases, eq(accessEntitlements.purchaseId, purchases.id))
    .where(
      and(
        isUsableHubRight,
        eq(accessEntitlements.sourceKind, "standalone_hub"),
        notInArray(accessEntitlements.status, FINISHED_STATUSES),
        isNull(accessEntitlements.telegramUserId),
        isNull(purchases.telegramUserId),
        lte(
          purchases.succeededAt,
          new Date(checkedAt.getTime() - OWNERLESS_PURCHASE_REPORT_AFTER_MS),
        ),
        or(
          isNull(accessEntitlements.expiresAt),
          gt(accessEntitlements.expiresAt, checkedAt),
        ),
      ),
    )
    .orderBy(purchases.succeededAt);

  return rows.map((row) => row.paymentIntentId);
}

/**
 * Says whether a Telegram user still has Hub access in a chat under the period model.
 * A paid continuation still waiting although its predecessor end is known is
 * reported as stalled: the member is kept and the chain needs attention.
 */
export async function findHubAccessCoverage(
  database: DatabaseExecutor,
  {
    chatId,
    checkedAt,
    hubChatId,
    telegramUserId,
  }: {
    chatId: string;
    checkedAt: Date;
    hubChatId: string | null;
    telegramUserId: string;
  },
): Promise<HubAccessCoverage> {
  const predecessor = alias(accessEntitlements, "predecessor");
  const predecessorPurchase = alias(purchases, "predecessor_purchase");
  const rightCohort = alias(onlineGroupCohorts, "right_cohort");
  const isInChat =
    chatId === hubChatId
      ? or(
          eq(accessEntitlements.telegramChatId, chatId),
          isNull(accessEntitlements.telegramChatId),
        )
      : eq(accessEntitlements.telegramChatId, chatId);

  const rights = await database
    .select({
      id: accessEntitlements.id,
      sourceKind: accessEntitlements.sourceKind,
      periodStartMode: accessEntitlements.periodStartMode,
      startsAt: accessEntitlements.startsAt,
      expiresAt: accessEntitlements.expiresAt,
      predecessorSourceKind: predecessor.sourceKind,
      predecessorExpiresAt: predecessor.expiresAt,
      predecessorCohortEndsAt: onlineGroupCohorts.accessEndsAt,
      rightCohortStartsAt: rightCohort.startsAt,
      purchasePaidAt: purchases.succeededAt,
      purchaseFirstSeenAt: purchases.firstSeenAt,
    })
    .from(accessEntitlements)
    .innerJoin(purchases, eq(accessEntitlements.purchaseId, purchases.id))
    .leftJoin(rightCohort, eq(rightCohort.id, purchases.onlineGroupCohortId))
    .leftJoin(
      predecessor,
      eq(predecessor.id, accessEntitlements.startsAfterEntitlementId),
    )
    .leftJoin(predecessorPurchase, eq(predecessorPurchase.id, predecessor.purchaseId))
    .leftJoin(
      onlineGroupCohorts,
      eq(onlineGroupCohorts.id, predecessorPurchase.onlineGroupCohortId),
    )
    .where(
      and(
        isUsableHubRight,
        isInChat,
        or(
          eq(accessEntitlements.telegramUserId, telegramUserId),
          and(
            isNull(accessEntitlements.telegramUserId),
            eq(purchases.telegramUserId, telegramUserId),
          ),
        ),
      ),
    );

  const hasActiveRight = rights.some((right) => {
    if (right.sourceKind === null) return false;
    const accessRight = {
      ...right,
      sourceKind: right.sourceKind,
      startsAt:
        right.sourceKind === "online_group"
          ? getPlusHubCoverageStart(right)
          : right.startsAt,
    };

    return isHubAccessRightActive(
      { ...accessRight, expiresAt: getRemovalBoundary(accessRight) },
      checkedAt,
    );
  });
  const stalledEntitlementIds = rights
    .filter((right) => {
      const isAwaiting =
        right.sourceKind === "standalone_hub" &&
        right.periodStartMode === "after_entitlement" &&
        right.startsAt === null &&
        right.expiresAt === null;
      const predecessorEndIsKnown =
        right.predecessorSourceKind === "online_group"
          ? right.predecessorCohortEndsAt !== null
          : right.predecessorExpiresAt !== null;

      return isAwaiting && predecessorEndIsKnown;
    })
    .map((right) => right.id);

  return { hasActiveRight, stalledEntitlementIds };
}

/**
 * К13: paid continuations still waiting for their dates although the predecessor's
 * end is known. Cohort closure fixes those dates in the same operation, so any such
 * row is stalled. Listed on every cron run, not only while its owner has an ended
 * right to process: after the first run the Plus right is marked and the owner would
 * drop out of view.
 */
export async function listStalledHubContinuations(
  database: DatabaseExecutor,
): Promise<string[]> {
  const predecessor = alias(accessEntitlements, "predecessor");
  const predecessorPurchase = alias(purchases, "predecessor_purchase");
  const rows = await database
    .select({ paymentIntentId: purchases.paymentIntentId })
    .from(accessEntitlements)
    .innerJoin(purchases, eq(accessEntitlements.purchaseId, purchases.id))
    .innerJoin(
      predecessor,
      eq(predecessor.id, accessEntitlements.startsAfterEntitlementId),
    )
    .leftJoin(predecessorPurchase, eq(predecessorPurchase.id, predecessor.purchaseId))
    .leftJoin(
      onlineGroupCohorts,
      eq(onlineGroupCohorts.id, predecessorPurchase.onlineGroupCohortId),
    )
    .where(
      and(
        isUsableHubRight,
        eq(accessEntitlements.sourceKind, "standalone_hub"),
        eq(accessEntitlements.periodStartMode, "after_entitlement"),
        isNull(accessEntitlements.startsAt),
        isNull(accessEntitlements.expiresAt),
        or(
          and(
            eq(predecessor.sourceKind, "online_group"),
            isNotNull(onlineGroupCohorts.accessEndsAt),
          ),
          and(
            ne(predecessor.sourceKind, "online_group"),
            isNotNull(predecessor.expiresAt),
          ),
        ),
      ),
    )
    .orderBy(purchases.succeededAt);

  return rows.map((row) => row.paymentIntentId);
}

/** Records the calendar end without revoking: expiry is not a cancelled payment. */
export async function markHubAccessRightsExpired(
  database: DatabaseExecutor,
  entitlementIds: readonly string[],
  now: Date,
): Promise<void> {
  if (entitlementIds.length === 0) return;

  await database
    .update(accessEntitlements)
    .set({ status: "expired", updatedAt: now })
    .where(
      and(
        inArray(accessEntitlements.id, [...entitlementIds]),
        isNull(accessEntitlements.revokedAt),
        notInArray(accessEntitlements.status, FINISHED_STATUSES),
      ),
    );
}
