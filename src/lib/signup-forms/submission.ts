import {
  INSTAGRAM_USERNAME_PATTERN,
  normalizePaymentCustomerFieldValue,
} from "@/lib/checkout/payment.constants";
import { EMAIL_PATTERN } from "@/lib/email-suggestion";

import type { SignupQuestionView } from "./form-state";

/*
 * One set of rules for a sign-up answer, run in the browser while the person types
 * and again on the server before anything is saved. The handles reuse the
 * checkout's normalisation, so a pasted profile link or a leading "@" is accepted
 * the same way in both places.
 */

export const SIGNUP_SHORT_TEXT_MAX = 200;
export const SIGNUP_LONG_TEXT_MAX = 1000;
export const SIGNUP_FULL_NAME_MAX = 120;
const EMAIL_MAX = 254;

/** The checkout's Telegram rule: "@" and 1-32 Latin letters, digits or "_". */
const TELEGRAM_HANDLE_PATTERN = /^@[A-Za-z0-9_]{1,32}$/u;

export type SignupFieldError = "required" | "invalid" | "too_long";

/** What the form asks besides the always-required name, email and Instagram. */
export type SignupFormRules = {
  asksCountry: boolean;
  asksTelegram: boolean;
  /** The tariffs a person picks from; empty when the form asks none. */
  offerIds: string[];
  questions: SignupQuestionView[];
};

export type SignupAnswerInput = {
  answers?: Record<string, unknown>;
  country?: unknown;
  email?: unknown;
  fullName?: unknown;
  instagram?: unknown;
  offerId?: unknown;
  telegram?: unknown;
};

export type NormalizedSignupAnswer = {
  country: string | null;
  email: string;
  fullName: string;
  instagram: string;
  normalizedEmail: string;
  offerId: string | null;
  telegram: string | null;
  values: Array<{
    optionCodes: string[] | null;
    questionId: string;
    textValue: string | null;
  }>;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

export const normalizeSignupFullName = (value: string) =>
  value.replace(/\s+/gu, " ").trim();
export const normalizeSignupEmail = (value: string) => value.trim();
export const normalizeSignupInstagram = (value: string) =>
  normalizePaymentCustomerFieldValue("instagram", value);
/**
 * A pasted t.me link becomes its handle, with one «@» in front. Characters a
 * handle cannot have stay, so the check can point at them: quietly dropping them
 * («anna.k» → «@annak») could name someone else's account.
 */
export const normalizeSignupTelegram = (value: string) => {
  const handle = value
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//iu, "")
    .replace(/[/?#].*$/u, "")
    .replace(/^@+/u, "");
  return handle ? `@${handle}` : "";
};

export const validateSignupFullName = (value: string): SignupFieldError | null => {
  const name = normalizeSignupFullName(value);
  if (!name) return "required";
  return name.length > SIGNUP_FULL_NAME_MAX ? "too_long" : null;
};

export const validateSignupEmail = (value: string): SignupFieldError | null => {
  const email = normalizeSignupEmail(value);
  if (!email) return "required";
  if (email.length > EMAIL_MAX) return "too_long";
  return EMAIL_PATTERN.test(email) ? null : "invalid";
};

export const validateSignupInstagram = (value: string): SignupFieldError | null => {
  const handle = normalizeSignupInstagram(value);
  if (!handle) return "required";
  return INSTAGRAM_USERNAME_PATTERN.test(handle) ? null : "invalid";
};

export const validateSignupTelegram = (value: string): SignupFieldError | null => {
  const handle = normalizeSignupTelegram(value);
  if (!handle || handle === "@") return null;
  return TELEGRAM_HANDLE_PATTERN.test(handle) ? null : "invalid";
};

const textLimit = (question: SignupQuestionView) =>
  question.kind === "long_text" ? SIGNUP_LONG_TEXT_MAX : SIGNUP_SHORT_TEXT_MAX;

export const validateSignupQuestion = (
  question: SignupQuestionView,
  value: unknown,
): SignupFieldError | null => {
  if (question.kind === "short_text" || question.kind === "long_text") {
    const answer = text(value).trim();
    if (!answer) return question.isRequired ? "required" : null;
    return answer.length > textLimit(question) ? "too_long" : null;
  }

  if (value !== undefined && value !== null && !Array.isArray(value)) return "invalid";
  const codes = (value ?? []) as unknown[];
  // Only the chosen codes themselves: anything else in the list is not an answer.
  if (codes.some((code) => typeof code !== "string")) return "invalid";
  if (codes.length === 0) return question.isRequired ? "required" : null;
  const known = new Set(question.options.map((option) => option.code));
  if (
    codes.some((code) => !known.has(code as string)) ||
    new Set(codes).size !== codes.length
  ) {
    return "invalid";
  }
  return question.kind === "single_choice" && codes.length > 1 ? "invalid" : null;
};

/**
 * Checks a whole answer against the form. Errors are keyed by field name
 * (`fullName`, `email`, `instagram`, `telegram`, `country`, `offerId`) or by
 * question id, each with a code the page words in the visitor's language.
 */
export const validateSignupAnswer = (
  input: SignupAnswerInput,
  rules: SignupFormRules,
):
  | { ok: true; value: NormalizedSignupAnswer }
  | { ok: false; errors: Record<string, SignupFieldError> } => {
  const errors: Record<string, SignupFieldError> = {};
  const fullName = normalizeSignupFullName(text(input.fullName));
  const email = normalizeSignupEmail(text(input.email));
  const instagram = normalizeSignupInstagram(text(input.instagram));

  const nameError = validateSignupFullName(fullName);
  if (nameError) errors.fullName = nameError;
  const emailError = validateSignupEmail(email);
  if (emailError) errors.email = emailError;
  const instagramError = validateSignupInstagram(instagram);
  if (instagramError) errors.instagram = instagramError;

  let telegram: string | null = null;
  if (rules.asksTelegram) {
    const handle = normalizeSignupTelegram(text(input.telegram));
    const telegramError = validateSignupTelegram(handle);
    if (telegramError) errors.telegram = telegramError;
    telegram = handle && handle !== "@" ? handle : null;
  }

  let country: string | null = null;
  if (rules.asksCountry && text(input.country)) {
    country = normalizePaymentCustomerFieldValue("country", text(input.country)) || null;
    if (!country) errors.country = "invalid";
  }

  let offerId: string | null = null;
  if (rules.offerIds.length === 1) {
    offerId = rules.offerIds[0] ?? null;
  } else if (rules.offerIds.length > 1) {
    offerId = text(input.offerId) || null;
    if (!offerId) errors.offerId = "required";
    else if (!rules.offerIds.includes(offerId)) errors.offerId = "invalid";
  }

  const answers = input.answers ?? {};
  const values: NormalizedSignupAnswer["values"] = [];
  for (const question of rules.questions) {
    const raw = answers[question.id];
    const error = validateSignupQuestion(question, raw);
    if (error) {
      errors[question.id] = error;
      continue;
    }
    if (question.kind === "short_text" || question.kind === "long_text") {
      const answer = text(raw).trim();
      if (answer)
        values.push({ optionCodes: null, questionId: question.id, textValue: answer });
    } else {
      const codes = Array.isArray(raw) ? (raw as string[]) : [];
      if (codes.length > 0) {
        values.push({ optionCodes: codes, questionId: question.id, textValue: null });
      }
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      country,
      email,
      fullName,
      instagram,
      normalizedEmail: email.toLowerCase(),
      offerId,
      telegram,
      values,
    },
  };
};
