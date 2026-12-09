import type { KeyboardEvent } from "react";

import type { InputOption } from "@/components/common/Input/Input.types";
import type { SignupLocale, SignupQuestionView } from "@/lib/signup-forms/form-state";
import type { SignupFormRules } from "@/lib/signup-forms/submission";

export type SignupFormCopy = {
  cardTitle: string;
  optional: string;
  severalOptions: string;
  fields: {
    country: { label: string; placeholder: string };
    email: { hint: string; label: string; placeholder: string; suggestion: string };
    fullName: { label: string; placeholder: string };
    instagram: { label: string; placeholder: string };
    tariff: { label: string };
    telegram: { label: string; placeholder: string };
    textPlaceholder: string;
  };
  errors: Record<
    | "choiceRequired"
    | "consent"
    | "countryInvalid"
    | "emailInvalid"
    | "emailRequired"
    | "formChanged"
    | "fullNameRequired"
    | "instagramInvalid"
    | "instagramRequired"
    | "network"
    | "rateLimited"
    | "server"
    | "telegramInvalid"
    | "textRequired"
    | "tooLong",
    string
  >;
  submit: string;
  sending: string;
  noScript: string;
  accepted: {
    title: string;
    text: string;
    fixHandle: string;
    contact: string;
    back: string;
  };
  duplicate: { title: string; text: string; contact: string; back: string };
  closed: { title: string; text: string; back: string };
  full: { title: string; text: string; back: string };
};

export type SignupFormProps = {
  backPath: string;
  /**
   * The page found sign-up closed or full. The form itself shows that card, so a
   * refresh after a refused send changes its props instead of swapping in a new
   * card: no second entrance, and the focus stays on the result.
   */
  closedAs?: "closed" | "full" | null;
  /** "… <link>privacy policy</link>." as the checkout words it. */
  consentText: string;
  copy: SignupFormCopy;
  countryOptions: InputOption[];
  formTitle: string;
  locale: SignupLocale;
  presetOfferId: string | null;
  /** The admin's preview: the form works, nothing is sent and nothing is counted. */
  previewNote?: string;
  productCode: string | null;
  rules: SignupFormRules;
  slug: string;
  /** Shown as a question only when the link did not bring the tariff. */
  tariffs: Array<{ id: string; label: string }>;
};

export type Values = {
  answers: Record<string, string | string[]>;
  country: string;
  email: string;
  fullName: string;
  instagram: string;
  offerId: string;
  telegram: string;
};

export type Status = "accepted" | "closed" | "duplicate" | "full" | "idle" | "sending";

export const DRAFT_VERSION = "v1";
/** Longer than the database's slowest wake (20 s to connect) plus the write. */
export const SUBMIT_TIMEOUT_MS = 35_000;
export const FIELD_ORDER = [
  "offerId",
  "fullName",
  "email",
  "instagram",
  "telegram",
  "country",
];

export const emptyValues = (presetOfferId: string | null): Values => ({
  answers: {},
  country: "",
  email: "",
  fullName: "",
  instagram: "",
  offerId: presetOfferId ?? "",
  telegram: "",
});

/** Option codes the question still has: a draft may carry one since removed. */
export const knownCodes = (question: SignupQuestionView, codes: string[]) =>
  codes.filter((code) => question.options.some((option) => option.code === code));

/*
 * Enter walks to the next field, as in the checkout: a phone's «Далее» must not
 * send the whole form and paint every empty field red. A choice question is one
 * stop (its chosen option, else its first), Enter on an option moves on rather
 * than changing the answer, the consent box is the last stop, and Enter there
 * sends the form.
 */
export const moveToNextField = (event: KeyboardEvent<HTMLFormElement>) => {
  const target = event.target;
  if (
    event.key !== "Enter" ||
    event.nativeEvent.isComposing ||
    !(target instanceof HTMLInputElement)
  ) {
    return;
  }
  const isChoice = (element: Element) =>
    element instanceof HTMLInputElement &&
    (element.type === "checkbox" || element.type === "radio");
  const stopOf = (element: HTMLElement) => {
    const group = isChoice(element)
      ? element.closest('[role="group"], [role="radiogroup"]')
      : null;
    return group
      ? (group.querySelector<HTMLElement>("input:checked") ??
          group.querySelector<HTMLElement>("input") ??
          element)
      : element;
  };
  const stops = [
    ...new Set(
      [...event.currentTarget.querySelectorAll<HTMLElement>("input, select, textarea")]
        .filter((element) => element.tabIndex >= 0)
        .map(stopOf),
    ),
  ];
  const next = stops[stops.indexOf(stopOf(target)) + 1];
  if (next) {
    event.preventDefault();
    next.focus();
  } else if (isChoice(target)) {
    // A text field sends the form by itself; a checkbox does not.
    event.preventDefault();
    event.currentTarget.requestSubmit();
  }
};

/** "Question (optional)": the note is quiet, in brackets, never set off by dots. */
export const withNote = (text: string, notes: Array<string | undefined>) => {
  const note = notes.filter(Boolean).join(", ");
  return note ? `${text} (${note})` : text;
};
