import { SEARCH_LENGTH, toAdminSearchTokens } from "@/lib/admin/search-tokens";

import { ADMIN_FEATURES } from "./admin.constants";
import type { AdminFeature, AdminFeatureId } from "./admin.types";

/** What else a section is called when it is looked for. */
const SECTION_WORDS: Record<AdminFeatureId, string> = {
  broadcasts: "письма",
  clients: "люди база",
  "inspiration-hub": "хаб библиотека",
  "invite-links": "приглашения",
  "online-group": "онлайн группа потоки",
  operations: "пульс журнал ошибки",
  overview: "главная",
  purchases: "продажи инвойсы оплаты отчёт",
  sales: "продукты тарифы",
  "signup-forms": "анкеты наборы",
};

const MAX_SECTIONS = 2;

/** Sections by the beginning of any of their words. */
export const findSections = (query: string): AdminFeature[] => {
  const typed = toAdminSearchTokens(query);
  if (query.trim().length < SEARCH_LENGTH.min || typed.length === 0) return [];
  return ADMIN_FEATURES.filter((feature) => {
    const words = `${feature.label} ${SECTION_WORDS[feature.id]}`
      .toLowerCase()
      .split(" ");
    return typed.every((token) => words.some((word) => word.startsWith(token)));
  }).slice(0, MAX_SECTIONS);
};

/** The text cut around the typed words: every second part, from the second, is a match. */
export const splitByWords = (text: string, query: string): string[] => {
  const words = toAdminSearchTokens(query)
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return words.length ? text.split(new RegExp(`(${words.join("|")})`, "giu")) : [text];
};
