import { isUuid } from "@/lib/uuid";

import { ADMIN_FEATURES } from "./admin.constants";
import type { AdminFeatureId } from "./admin.types";

/** One answer in «Формы записи», with its form. */
export type AnswerRef = { answerId: string; formId: string };

export type AdminDeepLink = {
  /** Null unless both ids are in the address. */
  answer: AnswerRef | null;
  client: string;
  purchasesSearch: string;
  view: AdminFeatureId | "";
};

/** Only a client record's id may stand in an address: never an email or a name. */
const CLIENT_CARD_KEY = /^customer:[0-9a-f-]{36}$/iu;

/**
 * The purchase alert links straight at a sale: `?view=purchases&q=<payment intent>`;
 * a client card has its own address: `?view=clients&client=customer:<id>`; so does an
 * answer: `?view=signup-forms&form=<id>&answer=<id>`.
 * An unknown view or client is ignored so a stale link still opens a working workspace.
 */
export const readAdminDeepLink = (searchParams: {
  get: (name: string) => string | null;
}): AdminDeepLink => {
  const view = searchParams.get("view")?.trim() ?? "";
  const client = searchParams.get("client")?.trim() ?? "";
  const answerId = searchParams.get("answer")?.trim() ?? "";
  const formId = searchParams.get("form")?.trim() ?? "";

  return {
    answer: isUuid(answerId) && isUuid(formId) ? { answerId, formId } : null,
    client: CLIENT_CARD_KEY.test(client) ? client : "",
    purchasesSearch: searchParams.get("q")?.trim() ?? "",
    view: ADMIN_FEATURES.some((feature) => feature.id === view)
      ? (view as AdminFeatureId)
      : "",
  };
};

/** The address of a client card; a person known only by email gets the list's address. */
export const clientCardHref = (key: string) =>
  CLIENT_CARD_KEY.test(key) ? `?view=clients&client=${key}` : "?view=clients";

/** The address of one answer in «Формы записи». */
export const signupAnswerHref = ({ answerId, formId }: AnswerRef) =>
  `?view=signup-forms&form=${formId}&answer=${answerId}`;

/** The card a browser history entry holds: its own state, or the address of a link. */
export const cardInHistory = () => {
  if (typeof window === "undefined") return "";
  const state = window.history.state as { clientCard?: unknown } | null;
  return typeof state?.clientCard === "string"
    ? state.clientCard
    : readAdminDeepLink(new URLSearchParams(window.location.search)).client;
};
