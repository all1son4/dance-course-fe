/*
 * The name a new round gets before Anna changes it (owner, 2026-11-29: «по
 * привязке»). The Online Group counts cohorts («4.0» → «5.0»); an offline place
 * counts months («Декабрь» → «Январь»); any other form counts months with the year
 * («Декабрь 2026»). Months are Warsaw months, like every date in the admin.
 */

export type SignupRoundLabelKind = "online-group" | "place" | "other";

const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
] as const;

const warsawMonth = (now: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    month: "numeric",
    timeZone: "Europe/Warsaw",
    year: "numeric",
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { month: read("month") - 1, year: read("year") };
};

const monthLabel = (month: number, year: number, withYear: boolean) =>
  withYear ? `${MONTHS[month]} ${year}` : MONTHS[month];

/** «Online Group 4.0» or «4.0» → 4. */
const cohortNumber = (title: string | null | undefined) => {
  const match = /(\d+)(?:\.\d+)?/u.exec(title ?? "");
  return match ? Number(match[1]) : null;
};

/** «Декабрь» or «Декабрь 2026» → its month and (when written) year. */
const parseMonthLabel = (label: string) => {
  const match = /^(\p{L}+)(?:\s+(\d{4}))?$/u.exec(label.trim());
  if (!match) return null;
  const month = MONTHS.findIndex(
    (name) => name.toLowerCase() === match[1]!.toLowerCase(),
  );
  return month === -1 ? null : { month, year: match[2] ? Number(match[2]) : null };
};

export const suggestFirstRoundLabel = ({
  kind,
  newestCohortTitle,
  now,
}: {
  kind: SignupRoundLabelKind;
  /** The newest Online Group cohort's title («Online Group 4.0»), if any. */
  newestCohortTitle?: string | null;
  now: Date;
}) => {
  if (kind === "online-group") {
    const number = cohortNumber(newestCohortTitle);
    return `${number ?? 1}.0`;
  }
  const { month, year } = warsawMonth(now);
  return monthLabel(month, year, kind === "other");
};

/** The round after `previousLabel`; falls back to the first-round rule. */
export const suggestNextRoundLabel = ({
  kind,
  newestCohortTitle,
  now,
  previousLabel,
}: {
  kind: SignupRoundLabelKind;
  newestCohortTitle?: string | null;
  now: Date;
  previousLabel: string;
}) => {
  if (kind === "online-group") {
    const previous = cohortNumber(previousLabel);
    const newest = cohortNumber(newestCohortTitle);
    if (previous === null)
      return suggestFirstRoundLabel({ kind, newestCohortTitle, now });
    return `${Math.max(previous + 1, newest ?? 0)}.0`;
  }
  const parsed = parseMonthLabel(previousLabel);
  if (!parsed) return suggestFirstRoundLabel({ kind, now });
  const current = warsawMonth(now);
  const year = parsed.year ?? current.year;
  const next = parsed.month + 1;
  return monthLabel(next % 12, year + Math.floor(next / 12), kind === "other");
};
