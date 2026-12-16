import type { SignupQuestionKind, SignupQuestionOption } from "@/db/schema";

/*
 * What the sign-up page needs to know about a form, independent of the database:
 * the round's state at a moment, and the admin's texts in the visitor's language with
 * English standing in for a language she left empty.
 */

export type SignupLocale = "en" | "pl" | "ru";

export type LocalizedText = { en: string; pl?: string | null; ru?: string | null };

export const pickLocalizedText = (text: LocalizedText, locale: string) => {
  const own = locale === "ru" ? text.ru : locale === "pl" ? text.pl : text.en;
  return own?.trim() ? own : text.en;
};

export const resolveSignupLocale = (locale: string): SignupLocale =>
  locale === "ru" || locale === "pl" ? locale : "en";

export type SignupRoundSnapshot = {
  isOpen: boolean;
  openedAt: Date | null;
  closesAt: Date | null;
  seatLimit: number | null;
};

/**
 * `draft`: never published, the public page does not exist. `open`: answers are
 * taken. `full`: open, but every seat is paid for. `closed`: closed by hand, the
 * date passed, or the current round has not been opened yet.
 */
export type SignupRoundState = "closed" | "draft" | "full" | "open";

/**
 * The one rule for «taking answers»: the round is open and its date has not passed. A
 * round past its date keeps `isOpen` until the admin acts, so every lock and every state
 * reads this instead of `isOpen` alone.
 */
export const isRoundTakingAnswers = (
  round: Pick<SignupRoundSnapshot, "closesAt" | "isOpen">,
  now: Date,
) => round.isOpen && !(round.closesAt && round.closesAt.getTime() <= now.getTime());

export const getSignupRoundState = ({
  now,
  publishedAt,
  round,
  seatsTaken,
}: {
  now: Date;
  publishedAt: Date | null;
  round: SignupRoundSnapshot | null;
  /** Paid answers: a sign-up alone does not take a seat. */
  seatsTaken: number;
}): SignupRoundState => {
  if (!publishedAt) return "draft";
  if (!round) return "closed";
  if (!isRoundTakingAnswers(round, now)) return "closed";
  return round.seatLimit !== null && seatsTaken >= round.seatLimit ? "full" : "open";
};

export type SignupQuestionView = {
  id: string;
  kind: SignupQuestionKind;
  isRequired: boolean;
  label: string;
  options: Array<{ code: string; label: string }>;
};

export const toSignupQuestionView = (
  question: {
    id: string;
    kind: SignupQuestionKind;
    isRequired: boolean;
    labelEn: string;
    labelPl: string | null;
    labelRu: string | null;
    options: SignupQuestionOption[] | null;
  },
  locale: string,
): SignupQuestionView => ({
  id: question.id,
  isRequired: question.isRequired,
  kind: question.kind,
  label: pickLocalizedText(
    { en: question.labelEn, pl: question.labelPl, ru: question.labelRu },
    locale,
  ),
  options: (question.options ?? []).map((option) => ({
    code: option.code,
    label: pickLocalizedText(option.labels, locale),
  })),
});
