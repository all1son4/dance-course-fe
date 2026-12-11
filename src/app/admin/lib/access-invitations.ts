import type { InvitationPayment } from "@/lib/access-invitations/payment";

import type { AdminInvitationEntry } from "../api/access-invitations/route";

/* «Пригласить»: the words and shapes its form, journal and entries share. */

export type Scope = "group" | "hub";
export type Product = "standard" | "plus" | "hub";
export type Kind = "join" | "renewal";
export type Locale = "ru" | "pl" | "en";
export type Target =
  | { ready: true; cohortTitle: string | null; chatTitle: string }
  | { ready: false; problem: string };
export type Duplicate = "cohort" | "hub";

export const LOCALE_NAMES_PREPOSITIONAL: Record<Locale, string> = {
  ru: "русском",
  pl: "польском",
  en: "английском",
};
export const LOCALE_NAMES: Record<Locale, string> = {
  ru: "русский",
  pl: "польский",
  en: "английский",
};
export const PRODUCT_LABELS: Record<Product, string> = {
  standard: "Standard",
  plus: "Plus",
  hub: "Hub",
};

export const PAYMENT_LABELS: Record<InvitationPayment, string> = {
  gift: "Подарок",
  awaiting: "Оплатит позже",
  paid_offsite: "Оплачено вне сайта",
};
/** The three as options, in the order of the form and of the journal's list. */
export const PAYMENT_OPTIONS = (Object.keys(PAYMENT_LABELS) as InvitationPayment[]).map(
  (value) => ({ label: PAYMENT_LABELS[value], value }),
);

export const PRODUCT_HINTS: Record<Exclude<Product, "hub">, string> = {
  standard: "Чат потока.",
  plus: "Чат потока и Inspiration Hub на всё время потока.",
};

export const KIND_HINTS: Record<Scope, Record<Kind, string>> = {
  group: {
    join: "Письмо сразу придёт с личными ссылками в Telegram.",
    renewal:
      "Письмо придёт со ссылкой на страницу: человек подтвердит Telegram и получит ссылки там же и письмом. Из чата прошлого потока уйдёт по обычному правилу после входа в новый.",
  },
  hub: {
    join: "8 недель с сегодняшнего дня, письмо сразу со ссылкой. Если человек уже в Hub, доступ продлится без новой ссылки.",
    renewal:
      "Письмо придёт со ссылкой на страницу проверки Telegram. 8 недель запишутся в момент проверки и продолжат текущий Hub.",
  },
};

export const ISSUE_ERRORS: Record<string, string> = {
  invalid_field: "Проверь поля формы.",
  network_error: "Ошибка сети. Проверь соединение и попробуй ещё раз.",
  rate_limited: "Слишком много попыток. Подожди минуту.",
};

export const emailStep = (email: AdminInvitationEntry["inviteEmail"]) => {
  const status = email?.status;
  if (status === "sent") return { label: "Письмо отправлено", failed: false };
  if (status === "failed" || status === "dead_letter") {
    return { label: "Письмо не ушло", failed: true };
  }
  if (status === "skipped") return { label: "Письмо не отправлялось", failed: false };
  return { label: "Письмо отправляется", failed: false };
};

export const ACCESS_DATE_PREFIX = {
  accessUntil: "доступ до",
  linkUntil: "до",
  opens: "откроется",
} as const;

export const emptyForm = (scope: Scope) => ({
  firstName: "",
  lastName: "",
  email: "",
  locale: "ru" as Locale,
  product: (scope === "hub" ? "hub" : "standard") as Product,
  kind: "join" as Kind,
  payment: "" as InvitationPayment | "",
  note: "",
});

export type InvitationFormState = ReturnType<typeof emptyForm>;
