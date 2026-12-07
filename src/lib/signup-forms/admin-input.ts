import {
  SIGNUP_FORM_PLACES,
  SIGNUP_QUESTION_KINDS,
  type SignupFormPlace,
  type SignupQuestionKind,
  type SignupQuestionOption,
} from "@/db/schema";

import { SIGNUP_SLUG_MAX, SIGNUP_SLUG_PATTERN } from "./slug";
import {
  normalizeSignupEmail,
  normalizeSignupFullName,
  normalizeSignupInstagram,
  normalizeSignupTelegram,
  validateSignupEmail,
  validateSignupFullName,
  validateSignupInstagram,
  validateSignupTelegram,
} from "./submission";

export { slugFromTitle } from "./slug";

/*
 * What the admin may send about a form, checked before anything reaches the
 * database: the same rules the table constraints hold, said as error codes the
 * admin turns into sentences. Empty RU/PL texts become null, so the page falls
 * back to English (the column checks refuse blank strings).
 */

export type AdminInputResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const SIGNUP_TITLE_MAX = 120;
export const SIGNUP_DESCRIPTION_MAX = 2000;
export const SIGNUP_ROUND_LABEL_MAX = 40;
export const SIGNUP_SEAT_LIMIT_MAX = 10_000;
export const SIGNUP_QUESTION_LABEL_MAX = 300;
export const SIGNUP_OPTION_LABEL_MAX = 120;
export const SIGNUP_OPTIONS_MAX = 30;
export const SIGNUP_MARK_LABEL_MAX = 40;
export const SIGNUP_NOTE_MAX = 2000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const OPTION_CODE_PATTERN = /^[a-z0-9_-]{1,40}$/u;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value);

const ok = <T>(value: T): AdminInputResult<T> => ({ ok: true, value });
const fail = <T>(error: string): AdminInputResult<T> => ({ ok: false, error });

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const optionalText = (value: unknown) => text(value) || null;

export const parseSignupSlug = (value: unknown): AdminInputResult<string> => {
  const slug = text(value).toLowerCase();
  return slug && slug.length <= SIGNUP_SLUG_MAX && SIGNUP_SLUG_PATTERN.test(slug)
    ? ok(slug)
    : fail("slug_invalid");
};

export type SignupBindingInput =
  | { kind: "none" }
  | { kind: "product"; productId: string }
  | { kind: "place"; place: SignupFormPlace };

export const parseSignupBinding = (
  value: unknown,
): AdminInputResult<SignupBindingInput> => {
  if (!value || typeof value !== "object") return fail("binding_invalid");
  const binding = value as { kind?: unknown; place?: unknown; productId?: unknown };
  if (binding.kind === "none") return ok({ kind: "none" });
  if (binding.kind === "product" && isUuid(binding.productId)) {
    return ok({ kind: "product", productId: binding.productId });
  }
  if (
    binding.kind === "place" &&
    SIGNUP_FORM_PLACES.includes(binding.place as SignupFormPlace)
  ) {
    return ok({ kind: "place", place: binding.place as SignupFormPlace });
  }
  return fail("binding_invalid");
};

export type SignupFormTexts = {
  titleEn: string;
  titleRu: string | null;
  titlePl: string | null;
  descriptionEn: string;
  descriptionRu: string | null;
  descriptionPl: string | null;
};

const parseTexts = (body: Record<string, unknown>): AdminInputResult<SignupFormTexts> => {
  const texts: SignupFormTexts = {
    descriptionEn: text(body.descriptionEn),
    descriptionPl: optionalText(body.descriptionPl),
    descriptionRu: optionalText(body.descriptionRu),
    titleEn: text(body.titleEn),
    titlePl: optionalText(body.titlePl),
    titleRu: optionalText(body.titleRu),
  };
  if (!texts.titleEn) return fail("title_required");
  const titles = [texts.titleEn, texts.titleRu, texts.titlePl];
  const descriptions = [texts.descriptionEn, texts.descriptionRu, texts.descriptionPl];
  if (titles.some((title) => (title ?? "").length > SIGNUP_TITLE_MAX)) {
    return fail("text_too_long");
  }
  if (descriptions.some((entry) => (entry ?? "").length > SIGNUP_DESCRIPTION_MAX)) {
    return fail("text_too_long");
  }
  return ok(texts);
};

export type SignupRoundSettings = {
  label: string;
  seatLimit: number | null;
  closesAt: Date | null;
};

export const parseSignupRoundLabel = (value: unknown): AdminInputResult<string> => {
  const label = text(value).replace(/\s+/gu, " ");
  return label && label.length <= SIGNUP_ROUND_LABEL_MAX
    ? ok(label)
    : fail("round_label_invalid");
};

export const parseSignupSeatLimit = (value: unknown): AdminInputResult<number | null> => {
  if (value === null) return ok(null);
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= SIGNUP_SEAT_LIMIT_MAX
    ? ok(value)
    : fail("seat_limit_invalid");
};

const parseRound = (value: unknown): AdminInputResult<SignupRoundSettings> => {
  if (!value || typeof value !== "object") return fail("round_invalid");
  const round = value as { closesAt?: unknown; label?: unknown; seatLimit?: unknown };
  const label = parseSignupRoundLabel(round.label);
  if (!label.ok) return fail(label.error);
  const seatLimit = parseSignupSeatLimit(round.seatLimit ?? null);
  if (!seatLimit.ok) return fail(seatLimit.error);
  let closesAt: Date | null = null;
  if (round.closesAt !== null && round.closesAt !== undefined) {
    closesAt = typeof round.closesAt === "string" ? new Date(round.closesAt) : null;
    if (!closesAt || Number.isNaN(closesAt.getTime())) return fail("closes_at_invalid");
  }
  return ok({ closesAt, label: label.value, seatLimit: seatLimit.value });
};

/** A new form: its English title, its address and where the site shows it. */
export type SignupFormCreateInput = {
  binding: SignupBindingInput;
  slug: string;
  titleEn: string;
};

export const parseSignupFormCreate = (
  value: unknown,
): AdminInputResult<SignupFormCreateInput> => {
  if (!value || typeof value !== "object") return fail("invalid_request_body");
  const body = value as Record<string, unknown>;
  const titleEn = text(body.titleEn);
  if (!titleEn) return fail("title_required");
  if (titleEn.length > SIGNUP_TITLE_MAX) return fail("text_too_long");
  const slug = parseSignupSlug(body.slug);
  if (!slug.ok) return fail(slug.error);
  const binding = parseSignupBinding(body.binding);
  if (!binding.ok) return fail(binding.error);
  return ok({ binding: binding.value, slug: slug.value, titleEn });
};

/** Everything the editor's «Сохранить» sends at once. */
export type SignupFormSettingsInput = SignupFormTexts & {
  asksCountry: boolean;
  asksTelegram: boolean;
  binding: SignupBindingInput;
  /** The round as the editor loaded it: a save from a stale tab is refused. */
  expectedRound?: SignupRoundSettings & { id: string };
  round: SignupRoundSettings;
  slug: string;
};

const parseExpectedRound = (
  value: unknown,
): AdminInputResult<(SignupRoundSettings & { id: string }) | undefined> => {
  if (value === undefined || value === null) return ok(undefined);
  if (typeof value !== "object" || !isUuid((value as { id?: unknown }).id)) {
    return fail("invalid_request_body");
  }
  const round = parseRound(value);
  if (!round.ok) return fail("invalid_request_body");
  return ok({ ...round.value, id: (value as { id: string }).id });
};

export const parseSignupFormSettings = (
  value: unknown,
): AdminInputResult<SignupFormSettingsInput> => {
  if (!value || typeof value !== "object") return fail("invalid_request_body");
  const body = value as Record<string, unknown>;
  const texts = parseTexts(body);
  if (!texts.ok) return fail(texts.error);
  const slug = parseSignupSlug(body.slug);
  if (!slug.ok) return fail(slug.error);
  const binding = parseSignupBinding(body.binding);
  if (!binding.ok) return fail(binding.error);
  const round = parseRound(body.round);
  if (!round.ok) return fail(round.error);
  const expectedRound = parseExpectedRound(body.expectedRound);
  if (!expectedRound.ok) return fail(expectedRound.error);
  if (typeof body.asksTelegram !== "boolean" || typeof body.asksCountry !== "boolean") {
    return fail("invalid_request_body");
  }
  return ok({
    ...texts.value,
    asksCountry: body.asksCountry,
    asksTelegram: body.asksTelegram,
    binding: binding.value,
    ...(expectedRound.value ? { expectedRound: expectedRound.value } : {}),
    round: round.value,
    slug: slug.value,
  });
};

export type SignupQuestionDraft = {
  isRequired: boolean;
  kind: SignupQuestionKind;
  labelEn: string;
  labelPl: string | null;
  labelRu: string | null;
  options: SignupQuestionOption[] | null;
};

const newOptionCode = () => `o${crypto.randomUUID().replace(/-/gu, "").slice(0, 8)}`;

/**
 * A question from the dialog. A choice keeps the codes its options already have,
 * so answers given before an edit still point at the same option; a new option
 * gets a fresh code.
 */
export const parseSignupQuestionDraft = (
  value: unknown,
  makeCode: () => string = newOptionCode,
): AdminInputResult<SignupQuestionDraft> => {
  if (!value || typeof value !== "object") return fail("invalid_request_body");
  const body = value as Record<string, unknown>;
  const kind = body.kind as SignupQuestionKind;
  if (!SIGNUP_QUESTION_KINDS.includes(kind)) return fail("question_kind_invalid");
  if (typeof body.isRequired !== "boolean") return fail("invalid_request_body");
  const labelEn = text(body.labelEn);
  const labelRu = optionalText(body.labelRu);
  const labelPl = optionalText(body.labelPl);
  if (!labelEn) return fail("question_label_required");
  if (
    [labelEn, labelRu, labelPl].some(
      (label) => (label ?? "").length > SIGNUP_QUESTION_LABEL_MAX,
    )
  ) {
    return fail("text_too_long");
  }

  const isChoice = kind === "single_choice" || kind === "multi_choice";
  if (!isChoice) {
    return ok({
      isRequired: body.isRequired,
      kind,
      labelEn,
      labelPl,
      labelRu,
      options: null,
    });
  }

  const rawOptions = Array.isArray(body.options) ? body.options : [];
  const options: SignupQuestionOption[] = [];
  const codes = new Set<string>();
  for (const raw of rawOptions) {
    if (!raw || typeof raw !== "object") return fail("options_invalid");
    const option = raw as { code?: unknown; labels?: Record<string, unknown> };
    const en = text(option.labels?.en);
    const ru = text(option.labels?.ru);
    const pl = text(option.labels?.pl);
    // A row left blank in the dialog is not an option.
    if (!en && !ru && !pl) continue;
    if (!en) return fail("option_label_required");
    if ([en, ru, pl].some((label) => label.length > SIGNUP_OPTION_LABEL_MAX)) {
      return fail("text_too_long");
    }
    let code =
      typeof option.code === "string" && OPTION_CODE_PATTERN.test(option.code)
        ? option.code
        : makeCode();
    while (codes.has(code)) code = makeCode();
    codes.add(code);
    options.push({
      code,
      labels: { en, ...(ru ? { ru } : {}), ...(pl ? { pl } : {}) },
    });
  }
  if (options.length === 0) return fail("options_required");
  if (options.length > SIGNUP_OPTIONS_MAX) return fail("options_too_many");
  return ok({ isRequired: body.isRequired, kind, labelEn, labelPl, labelRu, options });
};

export const parseSignupMarkLabel = (value: unknown): AdminInputResult<string> => {
  const label = text(value).replace(/\s+/gu, " ");
  return label && label.length <= SIGNUP_MARK_LABEL_MAX
    ? ok(label)
    : fail("mark_label_invalid");
};

/** A row Anna adds herself: a name is enough, everything else is optional. */
export type SignupManualAnswerInput = {
  country: string | null;
  email: string | null;
  fullName: string;
  instagram: string | null;
  note: string;
  /** The tariff's public id, checked against the form's tariffs by the caller. */
  offerId: string | null;
  paid: boolean;
  telegram: string | null;
};

export const parseSignupManualAnswer = (
  value: unknown,
): AdminInputResult<SignupManualAnswerInput> => {
  if (!value || typeof value !== "object") return fail("invalid_request_body");
  const body = value as Record<string, unknown>;
  const fullName = normalizeSignupFullName(
    typeof body.fullName === "string" ? body.fullName : "",
  );
  if (validateSignupFullName(fullName)) return fail("full_name_invalid");

  const email = normalizeSignupEmail(typeof body.email === "string" ? body.email : "");
  if (email && validateSignupEmail(email)) return fail("email_invalid");

  const instagram = normalizeSignupInstagram(
    typeof body.instagram === "string" ? body.instagram : "",
  );
  if (instagram && validateSignupInstagram(instagram)) return fail("instagram_invalid");

  const telegram = normalizeSignupTelegram(
    typeof body.telegram === "string" ? body.telegram : "",
  );
  if (telegram && validateSignupTelegram(telegram)) return fail("telegram_invalid");

  const country = text(body.country).toUpperCase();
  if (country && !/^[A-Z]{2}$/u.test(country)) return fail("country_invalid");

  const note = text(body.note);
  if (note.length > SIGNUP_NOTE_MAX) return fail("text_too_long");

  const offerId = text(body.offerId) || null;

  return ok({
    country: country || null,
    email: email || null,
    fullName,
    instagram: instagram || null,
    note,
    offerId,
    paid: body.paid === true,
    // «@» alone is an empty field, as on the public form.
    telegram: telegram && telegram !== "@" ? telegram : null,
  });
};

/** One change to an answer row: the manual payment tick, one mark, or the note. */
export type SignupAnswerPatch =
  | { kind: "paid"; paid: boolean }
  | { kind: "mark"; markId: string; on: boolean }
  | { kind: "note"; note: string };

export const parseSignupAnswerPatch = (
  value: unknown,
): AdminInputResult<SignupAnswerPatch> => {
  if (!value || typeof value !== "object") return fail("invalid_request_body");
  const body = value as Record<string, unknown>;
  if (typeof body.paid === "boolean") return ok({ kind: "paid", paid: body.paid });
  if (isUuid(body.markId) && typeof body.on === "boolean") {
    return ok({ kind: "mark", markId: body.markId, on: body.on });
  }
  if (typeof body.note === "string") {
    const note = body.note.trim();
    return note.length <= SIGNUP_NOTE_MAX
      ? ok({ kind: "note", note })
      : fail("text_too_long");
  }
  return fail("invalid_request_body");
};
