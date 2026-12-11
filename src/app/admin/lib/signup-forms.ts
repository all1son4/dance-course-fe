// Type-only imports from the data layer are erased at build time: nothing
// server-side reaches the admin bundle.
import type { SignupQuestionKind } from "@/db/schema";
import type {
  SignupAnswerRow,
  SignupAnswersPage,
  SignupBindingOptions,
  SignupBindingView,
  SignupFormDetail,
  SignupFormPhase,
  SignupFormSummary,
  SignupRoundTab,
} from "@/db/signup-forms-admin";

import { formatDayMonth, formatDayMonthTime, plural } from "./admin.utils";

/** A data-layer shape as it arrives over JSON: every Date is an ISO string. */
type Wire<T> = T extends Date
  ? string
  : T extends Array<infer Item>
    ? Wire<Item>[]
    : T extends object
      ? { [Key in keyof T]: Wire<T[Key]> }
      : T;

export type { SignupFormPhase };
export type SignupBinding = Wire<SignupBindingView>;
export type SignupFormEntry = Wire<SignupFormSummary>;
export type SignupFormFull = Wire<SignupFormDetail>;
export type SignupBindingChoices = Wire<SignupBindingOptions>;
export type SignupQuestion = SignupFormFull["questions"][number];
export type SignupMark = SignupFormFull["marks"][number];
export type SignupAnswer = Wire<SignupAnswerRow>;
export type SignupAnswersData = Wire<SignupAnswersPage> & {
  form: { slug: string; titleEn: string; titleRu: string | null };
  rounds: Wire<SignupRoundTab>[];
};

export const signupFormsEndpoint = "/admin/api/signup-forms";
export const signupFormEndpoint = (formId: string, ...rest: string[]) =>
  [signupFormsEndpoint, formId, ...rest].join("/");

/** Opens the form on the site as a draft or while closed: a fresh signed link per click. */
export const openSignupPreview = (formId: string) =>
  window.open(signupFormEndpoint(formId, "preview"), "_blank", "noopener");

/** The offline cards a form can stand on, by the name Anna knows them. */
export const SIGNUP_PLACE_NAMES: Record<"impro-room" | "offline-beginners", string> = {
  "impro-room": "Impro Room",
  "offline-beginners": "Начинающая группа",
};

/*
 * Where the form shows on the site, said as a phrase rather than «Продукт · …»
 * (owner, 2026-12-07: no dot-joined labels).
 */
export const bindingLabel = (binding: SignupBinding) =>
  binding.kind === "product"
    ? `На карточке «${binding.title}»`
    : binding.kind === "place"
      ? `На офлайн-карточке «${SIGNUP_PLACE_NAMES[binding.place]}»`
      : "Только по ссылке";

/** The binding as one select value: «none», «product:<id>», «place:<place>». */
export const bindingValue = (binding: SignupBinding) =>
  binding.kind === "product"
    ? `product:${binding.productId}`
    : binding.kind === "place"
      ? `place:${binding.place}`
      : "none";

export const bindingFromValue = (value: string) => {
  if (value.startsWith("product:")) {
    return { kind: "product" as const, productId: value.slice("product:".length) };
  }
  if (value === "place:impro-room" || value === "place:offline-beginners") {
    return {
      kind: "place" as const,
      place: value.slice("place:".length) as "impro-room" | "offline-beginners",
    };
  }
  return { kind: "none" as const };
};

/**
 * The language tabs of the texts Anna writes. English is required and stands in
 * for an empty translation; the panel's own note says so, not the tab.
 */
export type SignupLang = "en" | "pl" | "ru";
export const SIGNUP_LANG_TABS: Array<{ id: SignupLang; label: string }> = [
  { id: "en", label: "English" },
  { id: "ru", label: "Русский" },
  { id: "pl", label: "Polski" },
];

export const formTitle = (form: { titleEn: string; titleRu: string | null }) =>
  form.titleRu || form.titleEn;

/** The state as Anna reads it on a card: «Открыта · до 20 декабря, 23:59». */
export const phaseLabel = (
  phase: SignupFormPhase,
  round: { closesAt: string | null } | null,
) => {
  switch (phase) {
    case "open":
      return round?.closesAt
        ? `Открыта до ${formatDayMonthTime(round.closesAt)}`
        : "Открыта";
    case "full":
      return "Все места оплачены";
    case "ended":
      return round?.closesAt
        ? `Закрылась ${formatDayMonth(round.closesAt)}`
        : "Закрылась по дате";
    case "closed":
      return "Закрыта";
    case "draft":
      return "Черновик";
  }
};

/** The state in one word, where the dates are shown next to it. */
export const PHASE_WORDS: Record<SignupFormPhase, string> = {
  closed: "закрыта",
  draft: "черновик",
  ended: "закрылась по дате",
  full: "все места оплачены",
  open: "открыта",
};

export const phaseTone = (phase: SignupFormPhase) =>
  phase === "open" ? "success" : phase === "full" ? "warning" : "neutral";

/** Taking answers right now, so the action is «Закрыть запись». */
export const isTakingAnswers = (phase: SignupFormPhase) =>
  phase === "open" || phase === "full";

export const QUESTION_KIND_LABELS: Record<SignupQuestionKind, string> = {
  long_text: "Развёрнутый ответ",
  multi_choice: "Несколько вариантов",
  short_text: "Короткий ответ",
  single_choice: "Один вариант",
};

export const seatsText = (round: { paid: number; seatLimit: number | null }) =>
  round.seatLimit === null ? String(round.paid) : `${round.paid} из ${round.seatLimit}`;

/** «30 нояб., 23:48» in Warsaw time: short enough for a table column. */
export const shortDateTime = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "Europe/Warsaw",
  }).format(new Date(value));

export const answersCountText = (count: number) =>
  `${count} ${plural(count, "ответ", "ответа", "ответов")}`;

/** «1 ответ набора «Май» уйдёт в архив», «3 ответа … уйдут»: the verb agrees with the count. */
export const answersLeaveText = (count: number, roundLabel: string) =>
  `${answersCountText(count)} набора «${roundLabel}» ${plural(count, "уйдёт", "уйдут", "уйдут")} в архив этой формы`;

/*
 * Row colours (owner, 2026-11-30): a mark tints the whole row softly, the way a
 * conditional format does in Google Sheets. «Оплачено» is green and wins; then
 * the first ticked mark in the form's order. A mark's tone follows its position,
 * which only grows, so removing one mark never repaints the others.
 */

export type MarkTone = { fill: string; ink: string };

export const PAID_TONE: MarkTone = { fill: "rgba(24, 112, 58, 0.08)", ink: "#18703a" };

export const MARK_TONES: MarkTone[] = [
  { fill: "rgba(43, 74, 111, 0.08)", ink: "#2b4a6f" },
  { fill: "rgba(138, 83, 0, 0.09)", ink: "#8a5300" },
  { fill: "rgba(98, 64, 160, 0.08)", ink: "#6240a0" },
  { fill: "rgba(160, 40, 90, 0.07)", ink: "#a0285a" },
  { fill: "rgba(0, 110, 120, 0.08)", ink: "#006e78" },
  { fill: "rgba(110, 80, 40, 0.09)", ink: "#6e5028" },
];

export const markTone = (mark: { position: number }) =>
  MARK_TONES[mark.position % MARK_TONES.length]!;

export const isAnswerPaid = (
  answer: Pick<SignupAnswer, "paidByHandAt" | "paidOffsiteAt" | "paidOnSiteAt">,
) => Boolean(answer.paidOnSiteAt || answer.paidOffsiteAt || answer.paidByHandAt);

export const rowTone = (
  answer: Pick<
    SignupAnswer,
    "markIds" | "paidByHandAt" | "paidOffsiteAt" | "paidOnSiteAt"
  >,
  marks: Array<Pick<SignupMark, "id" | "position">>,
): MarkTone | null => {
  if (isAnswerPaid(answer)) return PAID_TONE;
  const first = [...marks]
    .sort((left, right) => left.position - right.position)
    .find((mark) => answer.markIds.includes(mark.id));
  return first ? markTone(first) : null;
};

/** Error codes from the API, as Anna reads them. */
export const SIGNUP_ERROR_TEXTS: Record<string, string> = {
  answer_duplicate: "Этот человек уже есть в наборе: та же почта или тот же Instagram.",
  binding_invalid: "Такой привязки нет. Обнови страницу и выбери снова.",
  binding_locked: "На форму уже ответили, привязку не поменять.",
  binding_taken: "У этой привязки уже есть своя форма.",
  closes_at_invalid: "Проверь дату закрытия.",
  closes_at_in_past:
    "Дата закрытия уже прошла: выбери будущую или закрой запись кнопкой.",
  closes_at_passed:
    "Дата закрытия уже прошла. Поставь новую в «Текущем наборе» и открой запись снова.",
  closes_at_required: "Укажи дату и время закрытия.",
  country_invalid: "Страна указана неверно.",
  description_required:
    "Сначала заполни описание на английском: без него форму не открыть.",
  email_invalid: "Проверь почту.",
  fields_locked:
    "Пока запись открыта, поля формы не меняются. Закрой запись и попробуй снова.",
  form_has_answers: "На форму уже ответили: удалить её нельзя.",
  form_changed:
    "Набор поменяли в другой вкладке или на телефоне. Обнови страницу и внеси правку снова.",
  full_name_invalid: "Нужно имя.",
  instagram_invalid: "Проверь ник в Instagram.",
  invalid_origin: "Не получилось. Обнови страницу и попробуй ещё раз.",
  invalid_request_body: "Не получилось. Обнови страницу и попробуй ещё раз.",
  mark_label_invalid: "Название отметки не длиннее 40 знаков.",
  mark_label_taken: "Такая отметка уже есть.",
  mark_not_found: "Отметки уже нет. Обнови страницу.",
  network_error: "Ошибка сети. Проверь интернет и попробуй ещё раз.",
  not_found: "Не нашлось. Обнови страницу.",
  offer_invalid: "Такого тарифа у формы нет.",
  option_label_required: "У каждого варианта нужен текст на английском.",
  options_required: "Добавь хотя бы один вариант.",
  options_too_many: "Вариантов не больше 30.",
  payload_too_large: "Слишком много текста за один раз.",
  question_kind_invalid: "Выбери, как отвечают на вопрос.",
  question_label_required: "Нужен текст вопроса на английском.",
  questions_locked:
    "Пока запись открыта, вопросы не меняются. Закрой запись и попробуй снова.",
  rate_limit_unavailable: "Сайт сейчас не принимает изменения. Попробуй через минуту.",
  rate_limited: "Слишком часто. Подожди минуту и попробуй снова.",
  round_archived: "Этот набор уже в архиве: строки добавляются в текущий.",
  round_label_invalid: "Нужно название набора, до 40 знаков.",
  round_label_taken: "Набор с таким названием уже был. Придумай другое.",
  seat_limit_invalid: "Укажи лимит целым числом мест, больше нуля.",
  seats_full: "Все места оплачены.",
  signup_forms_unavailable:
    "Сайт не ответил вовремя. Подожди немного и попробуй ещё раз.",
  slug_invalid: "В адресе только латиница, цифры и дефис, не длиннее 60 знаков.",
  slug_locked: "На форму уже ответили, адрес не поменять.",
  slug_taken: "Такой адрес уже занят другой формой.",
  telegram_invalid: "Проверь ник в Telegram.",
  text_too_long: "Слишком длинный текст.",
  title_required: "Нужно название на английском.",
  unsupported_media_type: "Не получилось. Обнови страницу и попробуй ещё раз.",
};

export const signupErrorText = (
  code: string,
  fallback = "Не получилось. Попробуй ещё раз.",
) => SIGNUP_ERROR_TEXTS[code] ?? fallback;
