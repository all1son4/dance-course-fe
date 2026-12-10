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

const monthLabel = (month: number, year: number, withYear: boolean) => {
  const name = MONTHS[month];
  if (!name) throw new Error("signup_round_month_invalid");
  return withYear ? `${name} ${year}` : name;
};

/**
 * «Online Group 4.0», «4.0» or «4» → 4. A year is not a cohort: a round named
 * «Декабрь 2026» must not suggest «2027.0».
 */
const cohortNumber = (title: string | null | undefined) => {
  const match = /(?:^|\s)(\d{1,3})(?:\.\d+)?(?=\s|$)/u.exec(title?.trim() ?? "");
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

/**
 * The round after `previousLabel`; falls back to the first-round rule. An
 * offline place names rounds by month alone, so a year later «Январь» is taken
 * by its archived round: the suggestion then carries the year.
 */
export const suggestNextRoundLabel = ({
  kind,
  newestCohortTitle,
  now,
  previousLabel,
  takenLabels = [],
}: {
  kind: SignupRoundLabelKind;
  newestCohortTitle?: string | null;
  now: Date;
  previousLabel: string;
  /** Every round name the form already has, archived ones included. */
  takenLabels?: string[];
}) => {
  if (kind === "online-group") {
    const previous = cohortNumber(previousLabel);
    const newest = cohortNumber(newestCohortTitle);
    if (previous === null)
      return suggestFirstRoundLabel({ kind, newestCohortTitle, now });
    return `${Math.max(previous + 1, newest ?? 0)}.0`;
  }
  const parsed = parseMonthLabel(previousLabel);
  const taken = new Set(takenLabels.map((label) => label.trim().toLowerCase()));
  const free = (month: number, year: number) => {
    const label = monthLabel(month, year, kind === "other");
    return taken.has(label.toLowerCase()) ? monthLabel(month, year, true) : label;
  };
  if (!parsed) {
    const { month, year } = warsawMonth(now);
    return kind === "place" ? free(month, year) : suggestFirstRoundLabel({ kind, now });
  }
  const current = warsawMonth(now);
  // «Январь 2027» after «Декабрь 2026», or after «Декабрь» seen this December.
  const year = parsed.year ?? current.year;
  const next = parsed.month + 1;
  return free(next % 12, year + Math.floor(next / 12));
};
