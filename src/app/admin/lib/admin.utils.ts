import { SELLABLE_PRODUCTS_LIST } from "@/constants/sellable-products";
import { warsawClockToInstant } from "@/lib/inspiration-hub/calendar";

import {
  LESSON_LANGUAGE_LABELS,
  OFFER_TYPE_LABELS,
  RATE_LIMITED_STATUS_TEXT,
} from "./admin.constants";
import type {
  AdminPurchasesPreviousSummary,
  AdminPurchasesSummary,
  ChoreoSelection,
  LessonLanguage,
  LinkState,
} from "./admin.types";

// The admin works from Warsaw: every time in the admin is Warsaw time.
export const formatDateTime = (value: string, timeZone = "Europe/Warsaw") => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).format(date);
};

/** «19 ноября» in Warsaw time. */
export const formatDayMonth = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Warsaw",
  }).format(new Date(value));

/** «19 ноября 2026 г.» in Warsaw time, for dates that may be years away. */
export const formatDate = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Warsaw",
    year: "numeric",
  }).format(new Date(value));

/** «19 ноября, 14:35» in Warsaw time, like every admin time. */
export const formatDayMonthTime = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "long",
    timeZone: "Europe/Warsaw",
  }).format(new Date(value));

/** Russian plural: 1 письмо, 2 письма, 5 писем (one helper for the whole site). */
export { plural } from "@/lib/plural";

/** The Warsaw wall-clock parts of a moment, whatever the device's time zone. */
const warsawParts = (date: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      minute: "2-digit",
      month: "2-digit",
      timeZone: "Europe/Warsaw",
      year: "numeric",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  ) as Record<"day" | "hour" | "minute" | "month" | "year", string>;

/** A `datetime-local` value shown in Warsaw time ("По Варшаве"), not the device's. */
export const formatDateTimeInput = (value: string) => {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "";
  }

  const parts = warsawParts(date);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

/**
 * The moment a `datetime-local` value means when read as Warsaw time: "2026-11-23T18:00"
 * is 17:00 UTC in winter on every device. The autumn hour that happens twice is its
 * first occurrence, like every other Warsaw date on the site.
 */
export const parseWarsawDateTimeInput = (value: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(value);
  if (!match) return "";

  const [, year, month, day, hour, minute] = match.map(Number);
  return warsawClockToInstant({
    day: day!,
    hour: hour!,
    minute: minute!,
    month: month!,
    year: year!,
  }).toISOString();
};

export const resolveLinkStateLabel = (state: LinkState) =>
  state === "used"
    ? "Использована"
    : state === "expired"
      ? "Истекла"
      : "Ещё не использована";

export const getChoreoSelections = () =>
  SELLABLE_PRODUCTS_LIST.filter((product) => product.type === "choreo")
    .flatMap((product) =>
      product.offers.flatMap((offer) =>
        (["ru", "en"] as LessonLanguage[]).map((lessonLanguage) => {
          const offerTypeLabel = OFFER_TYPE_LABELS[offer.code] ?? offer.label;

          return {
            key: `${product.id}::${offer.id}::${lessonLanguage}`,
            // Same line as the history: the purchase line, then the language as a side note.
            label: `${product.shortTitle} · ${offerTypeLabel} (${LESSON_LANGUAGE_LABELS[lessonLanguage]})`,
            lessonLanguage,
            offerId: offer.id,
            productId: product.id,
          } satisfies ChoreoSelection;
        }),
      ),
    )
    .sort((left, right) => left.label.localeCompare(right.label, "ru"));

const GENERATOR_ERROR_MESSAGES: Record<string, string> = {
  invalid_offer_selection: "Такой вариант выдать нельзя. Обнови страницу и выбери снова.",
  invalid_origin: "Открой админку заново по обычному адресу и повтори.",
  network_error: "Нет связи с сервером, ссылка не создана. Проверь интернет и повтори.",
  rate_limited: RATE_LIMITED_STATUS_TEXT,
  unauthorized: "Сессия закончилась. Введи пароль ещё раз.",
};

const GENERATOR_REASON_MESSAGES: Record<string, string> = {
  channel_not_configured:
    "У этого курса или разбора не подключён Telegram-канал. Напиши разработчику.",
  offer_not_supported:
    "Для этого варианта бесплатный доступ не выдаётся. Напиши разработчику.",
};

export const resolveGeneratorErrorMessage = (errorCode: string, reason: string) =>
  GENERATOR_ERROR_MESSAGES[errorCode] ??
  GENERATOR_REASON_MESSAGES[reason] ??
  "Ссылка не создалась. Попробуй ещё раз, а если повторится, напиши разработчику.";

/**
 * «Покупки»: a month against the previous one. Money compares only when both months
 * have their Stripe fees; nothing compares against a month without any activity.
 */
export const buildMonthComparison = ({
  previousSummary,
  summary,
}: {
  previousSummary: AdminPurchasesPreviousSummary | null;
  summary: AdminPurchasesSummary | null;
}) => {
  // A month with zero prior activity has nothing meaningful to compare against.
  const hasPreviousData = Boolean(
    previousSummary &&
    (previousSummary.salesCount > 0 ||
      previousSummary.plnTotalMinor > 0 ||
      previousSummary.eurTotalMinor > 0),
  );
  const comparable = hasPreviousData && previousSummary?.stripeFinancialDataComplete;
  const grossDelta =
    comparable &&
    previousSummary?.grossTotalMinor != null &&
    summary?.grossTotalMinor != null
      ? summary.grossTotalMinor - previousSummary.grossTotalMinor
      : null;
  const netDelta =
    comparable && previousSummary?.netTotalMinor != null && summary?.netTotalMinor != null
      ? summary.netTotalMinor - previousSummary.netTotalMinor
      : null;
  const countDelta =
    hasPreviousData && previousSummary && summary
      ? summary.salesCount - previousSummary.salesCount
      : null;

  return { countDelta, grossDelta, netDelta };
};
