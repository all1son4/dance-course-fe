import type { MyAccessCard } from "@/lib/my-access/cards";
import { getAdminPurchaseLine } from "@/lib/sellable-products-localization";
import { DAY_MS } from "@/lib/time";

/*
 * Which accesses keep a person's data from being erased (owner, 2026-12-11): a paid
 * access with an end date is waited out, or the bot could no longer recognise the
 * member and remove them on time. A lifetime or never opened access only warns.
 */

/** The nightly run removes a member after the end; it gets two nights for it. */
export const ACCESS_END_MARGIN_MS = 2 * DAY_MS;

export type PersonAccess = {
  title: string;
  /** Erasing waits for this access. */
  blocks: boolean;
  /** Its recorded end, or null while the end is not known yet. */
  endsAtIso: string | null;
};

const BLOCKING_KEYS = new Set([
  "channel.until",
  "hub.activeUntil",
  "hub.afterCohort",
  "hub.scheduled",
  "plusHub.closed",
  "plusHub.until",
]);

const hasAnEnd = (card: MyAccessCard) =>
  BLOCKING_KEYS.has(card.status.key) ||
  card.status.key.startsWith("group.") ||
  // A Plus Hub runs as long as its cohort; an old one without a cohort never ends.
  (card.status.key === "plusHub.included" &&
    card.note?.key === "plusHub.duringCohortUntil");

const endOf = (card: MyAccessCard): string | null => {
  const end = card.status.values?.end;
  if (typeof end === "string") return end;
  if (card.calendar?.kind === "end") return card.calendar.at;
  return card.period?.end ?? null;
};

/** The cards of «Мой доступ» as the erasure reads them; an ended one says nothing. */
export const toPersonAccesses = (cards: MyAccessCard[]): PersonAccess[] =>
  cards
    .filter((card) => card.status.key !== "hub.ended")
    .map((card) => ({
      blocks: hasAnEnd(card),
      endsAtIso: hasAnEnd(card) ? endOf(card) : null,
      title:
        card.title === "hub"
          ? "Inspiration Hub"
          : (card.title.cohortName ??
            getAdminPurchaseLine(card.title.offerExternalId) ??
            "Доступ"),
    }));

/**
 * The first day the data can be erased: after every access that has an end and after
 * a fresh payment. Null when nothing stands in the way or an end is not known yet.
 */
export const erasableFrom = ({
  accesses,
  recentPaymentUntil,
}: {
  accesses: PersonAccess[];
  recentPaymentUntil: string | null;
}): string | null => {
  const ends = accesses
    .filter((access) => access.blocks)
    .map((access) => access.endsAtIso);
  if (ends.includes(null)) return null;
  const dates = [
    ...ends.map((end) => Date.parse(end ?? "") + ACCESS_END_MARGIN_MS),
    ...(recentPaymentUntil ? [Date.parse(recentPaymentUntil)] : []),
  ];
  return dates.length ? new Date(Math.max(...dates)).toISOString() : null;
};
