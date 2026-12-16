import {
  normalizeSignupEmail,
  normalizeSignupFullName,
  normalizeSignupInstagram,
  normalizeSignupTelegram,
  validateSignupEmail,
  validateSignupFullName,
  validateSignupInstagram,
  validateSignupTelegram,
} from "@/lib/signup-forms/submission";

/*
 * What the admin types in the client base, checked the way the sign-up form checks it:
 * the same name, email and handle rules, so a client she adds by hand looks like
 * one a form brought. Field errors come back by field, for the dialog to show.
 */

export const CLIENT_NOTE_MAX = 4000;
export const CLIENT_MARK_LABEL_MAX = 40;
export const CLIENT_KEEP_REASON_MAX = 200;

export type ClientContactsInput = {
  country: string | null;
  email: string | null;
  fullName: string;
  instagram: string | null;
  telegram: string | null;
};

export type ClientField = "country" | "email" | "fullName" | "instagram" | "telegram";
export type ClientFieldErrors = Partial<
  Record<ClientField, "required" | "invalid" | "too_long">
>;

const text = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * Name, email, Instagram, Telegram and country. A pasted profile link becomes its
 * handle; an empty field is null. Whether at least one contact is there is the
 * caller's rule (a Telegram-only client keeps their account as one).
 */
export const parseClientContacts = (
  value: unknown,
): { contacts: ClientContactsInput; errors: ClientFieldErrors } => {
  const body = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const errors: ClientFieldErrors = {};

  const fullName = normalizeSignupFullName(text(body.fullName));
  const nameError = validateSignupFullName(fullName);
  if (nameError) errors.fullName = nameError;

  const email = normalizeSignupEmail(text(body.email));
  if (email) {
    const emailError = validateSignupEmail(email);
    if (emailError) errors.email = emailError;
  }

  const instagram = normalizeSignupInstagram(text(body.instagram));
  if (instagram) {
    const instagramError = validateSignupInstagram(instagram);
    if (instagramError) errors.instagram = instagramError;
  }

  const telegram = normalizeSignupTelegram(text(body.telegram));
  if (telegram && telegram !== "@") {
    const telegramError = validateSignupTelegram(telegram);
    if (telegramError) errors.telegram = telegramError;
  }

  const country = text(body.country).trim().toUpperCase();
  if (country && !/^[A-Z]{2}$/u.test(country)) errors.country = "invalid";

  return {
    contacts: {
      country: country || null,
      email: email ? email.toLowerCase() : null,
      fullName,
      instagram: instagram || null,
      telegram: telegram && telegram !== "@" ? telegram : null,
    },
    errors,
  };
};

/**
 * Whether a stored Instagram or Telegram value is a handle. Old invitations kept the
 * admin's «Для кого» label in the Telegram field and early payments a name or an
 * address: those are not handles and are never shown or offered as one.
 */
export const isNetworkHandle = (
  network: "instagram" | "telegram",
  value: string | null | undefined,
) => {
  const raw = value?.trim() ?? "";
  if (!raw.replace(/^@+/u, "") || /\s/u.test(raw)) return false;
  return network === "telegram"
    ? validateSignupTelegram(raw) === null
    : validateSignupInstagram(raw) === null;
};

/** How the card compares values, and keeps the ones the admin turned down. */
export const choiceKey = (value: string) =>
  value.trim().replace(/^@+/u, "").toLowerCase();

/** The note as typed, without trailing blanks; null when there is nothing left. */
export const parseClientNote = (value: unknown): string | null | undefined => {
  const note = text(value).replace(/\s+$/u, "");
  return note.length > CLIENT_NOTE_MAX ? undefined : note.trim() ? note : null;
};

/** A mark's name: one line of up to 40 characters. */
export const parseClientMarkLabel = (value: unknown): string | null => {
  const label = text(value).replace(/\s+/gu, " ").trim();
  return label && label.length <= CLIENT_MARK_LABEL_MAX ? label : null;
};

/** Why the admin keeps someone one more year: required, one line. */
export const parseClientKeepReason = (value: unknown): string | null => {
  const reason = text(value).replace(/\s+/gu, " ").trim();
  return reason && reason.length <= CLIENT_KEEP_REASON_MAX ? reason : null;
};
