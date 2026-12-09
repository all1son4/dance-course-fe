import { formatDateTimeInput } from "./admin.utils";
import {
  bindingValue,
  type SignupBindingChoices,
  type SignupFormFull,
  type SignupQuestion,
} from "./signup-forms";

/*
 * A form's card (components/signup-form-editor.tsx): the draft «Сохранить»
 * sends, what a load brings and what a question's row says. Pure, no React.
 */

export type Draft = {
  asksCountry: boolean;
  asksTelegram: boolean;
  binding: string;
  closesAt: string;
  descriptionEn: string;
  descriptionPl: string;
  descriptionRu: string;
  label: string;
  limited: boolean;
  seatLimit: string;
  slug: string;
  titleEn: string;
  titlePl: string;
  titleRu: string;
  untilDate: boolean;
};

export const draftOf = (form: SignupFormFull): Draft => ({
  asksCountry: form.asksCountry,
  asksTelegram: form.asksTelegram,
  binding: bindingValue(form.binding),
  closesAt: form.round?.closesAt ? formatDateTimeInput(form.round.closesAt) : "",
  descriptionEn: form.descriptionEn,
  descriptionPl: form.descriptionPl ?? "",
  descriptionRu: form.descriptionRu ?? "",
  label: form.round?.label ?? "",
  limited: form.round?.seatLimit !== null && form.round?.seatLimit !== undefined,
  seatLimit: form.round?.seatLimit ? String(form.round.seatLimit) : "",
  slug: form.slug,
  titleEn: form.titleEn,
  titlePl: form.titlePl ?? "",
  titleRu: form.titleRu ?? "",
  untilDate: Boolean(form.round?.closesAt),
});

export const TEXT_KEYS = {
  en: { description: "descriptionEn", title: "titleEn" },
  pl: { description: "descriptionPl", title: "titlePl" },
  ru: { description: "descriptionRu", title: "titleRu" },
} as const;

/** What the person sees under a question: its options, or the size of its field. */
export const questionMeta = (question: SignupQuestion) =>
  question.kind === "single_choice" || question.kind === "multi_choice"
    ? `Варианты: ${(question.options ?? [])
        .map((option) => option.labels.ru || option.labels.en)
        .join(", ")}`
    : question.kind === "long_text"
      ? "Большое поле, до 1000 знаков"
      : "Одна строка";

export type Loaded = {
  bindings: SignupBindingChoices;
  form: SignupFormFull;
};
