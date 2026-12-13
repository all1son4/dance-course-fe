import type { CohortOverview } from "@/lib/online-group/cohort-admin";

import type { AdminTone } from "../styles/tokens.styles";
import { formatDayMonth, plural } from "./admin.utils";

/*
 * What «Потоки» shows about each cohort, computed from the cohort records: its
 * status, the order of the list, the running cohort and the one before it.
 */

export const formatWarsawDay = (day: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

/**
 * «Среди приглашённых: 3 подарка, 2 оплачены вне сайта, 1 оплатит позже.» Empty while
 * none of them is marked: the figure «по приглашению» already says how many there are.
 */
export const describeInvitedPayments = ({
  invitedParticipants,
  invitedPayments: { awaiting, gift, paidOffsite, paidSite },
}: Pick<CohortOverview["facts"], "invitedParticipants" | "invitedPayments">) => {
  const unmarked = invitedParticipants - awaiting - gift - paidOffsite - paidSite;
  if (unmarked === invitedParticipants) return "";
  const parts = [
    gift && `${gift} ${plural(gift, "подарок", "подарка", "подарков")}`,
    paidSite &&
      `${paidSite} ${plural(paidSite, "оплачено", "оплачены", "оплачено")} на сайте`,
    paidOffsite &&
      `${paidOffsite} ${plural(paidOffsite, "оплачено", "оплачены", "оплачено")} вне сайта`,
    awaiting && `${awaiting} ${plural(awaiting, "оплатит", "оплатят", "оплатят")} позже`,
    unmarked && `${unmarked} без отметки`,
  ].filter(Boolean);
  return `Среди приглашённых: ${parts.join(", ")}.`;
};

export const cohortStatus = (
  cohort: CohortOverview,
  cohorts: CohortOverview[],
  now: number,
): { label: string; tone: AdminTone } => {
  if (cohort.closedAt) {
    // A closure can be set ahead (the launch transfer does): say when, not "closed".
    return Date.parse(cohort.closedAt) > now
      ? { label: `Закроется ${formatDayMonth(cohort.closedAt)}`, tone: "warning" }
      : { label: "Закрыт", tone: "neutral" };
  }
  const started = Date.parse(cohort.startsAt) <= now;
  if (cohort.salesEnabled)
    return { label: started ? "Идёт и продаётся" : "Продаётся", tone: "success" };
  const previous = cohorts.find((candidate) => candidate.id === cohort.previousCohortId);
  if (previous && !previous.closedAt)
    return { label: "Ждёт закрытия предыдущего", tone: "warning" };
  return started
    ? { label: "Идёт", tone: "info" }
    : { label: "Запланирован", tone: "neutral" };
};

/** A cohort that has started and is not closed yet. */
export const isRunning = (cohort: CohortOverview, now: number) =>
  !cohort.closedAt && Date.parse(cohort.startsAt) <= now;

/** The cohort this one follows, when the list has it. */
export const findPreviousCohort = (
  cohorts: CohortOverview[] | null,
  cohort: CohortOverview,
) => cohorts?.find((candidate) => candidate.id === cohort.previousCohortId);

/** Current cohort first, then what comes next, then history. */
export const orderCohorts = (cohorts: CohortOverview[], now: number) => {
  const rank = (cohort: CohortOverview) =>
    cohort.closedAt ? 2 : Date.parse(cohort.startsAt) <= now ? 0 : 1;
  return [...cohorts].sort((left, right) => {
    const byRank = rank(left) - rank(right);
    if (byRank !== 0) return byRank;
    const byStart = Date.parse(left.startsAt) - Date.parse(right.startsAt);
    return rank(left) === 2 ? -byStart : byStart;
  });
};
