import { getAccountingCalendarDateValue } from "@/lib/accounting-month";

/*
 * A client's history in the card: what the admin did (her own entries: a channel, a day,
 * a short text) and what the person did on the site (purchases, invitations, forms,
 * letters, chat joins, ends of access). Site events are read where they live, never
 * stored twice; this module turns their facts into one list and words it. No database
 * here, so the card and its tests share it.
 */

export const HISTORY_CHANNELS = [
  "instagram",
  "telegram",
  "email",
  "in_person",
  "other",
] as const;

export type HistoryChannel = (typeof HISTORY_CHANNELS)[number];

export const HISTORY_CHANNEL_NAMES: Record<HistoryChannel, string> = {
  email: "Почта",
  in_person: "Лично",
  instagram: "Instagram",
  other: "Другое",
  telegram: "Telegram",
};

export const HISTORY_TEXT_MAX = 500;

/** Never health or other special data: the privacy policy promises it, the law asks it. */
export const PERSONAL_DATA_HINT = "Не пиши о здоровье и травмах: их хранить нельзя.";

/** The newest this many stay open in the card; the rest fold. */
export const HISTORY_OPEN_ITEMS = 5;

/** No entry is dated before the base existed. */
const EARLIEST_DAY = "2020-01-01";

export type HistoryEntry = {
  kind: "entry";
  id: string;
  channel: HistoryChannel;
  /** The day it happened, `YYYY-MM-DD` in Warsaw. */
  day: string;
  text: string;
  createdAtIso: string;
};

export type HistoryEventType =
  | "accessEnd"
  | "added"
  | "chat"
  | "form"
  | "invitation"
  | "invitationPaid"
  | "letter"
  | "purchase"
  | "unsubscribe";

export type HistoryEvent = {
  kind: "event";
  id: string;
  type: HistoryEventType;
  day: string;
  /** What it was about: a purchase line, a form and its round, a cycle, a mailing. */
  title: string;
  /** A form: paid or not, when its answers went, the admin's note on the answer. */
  paid?: boolean;
  removedDay?: string;
  answerNote?: string;
  /** Where the card can open it: a purchase by its payment, a form answer. */
  purchaseRef?: string;
  answerRef?: { answerId: string; formId: string };
};

export type HistoryItem = HistoryEntry | HistoryEvent;

/* ---------- The admin's entry, as typed ---------- */

export type HistoryEntryInput = { channel: HistoryChannel; day: string; text: string };

export type HistoryEntryError =
  | "history_channel_invalid"
  | "history_day_invalid"
  | "history_text_required"
  | "history_text_too_long";

const isChannel = (value: unknown): value is HistoryChannel =>
  typeof value === "string" && (HISTORY_CHANNELS as readonly string[]).includes(value);

const isCalendarDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Today in Warsaw, `YYYY-MM-DD`: an entry is never dated after it. */
export const historyToday = (now = new Date()) => getAccountingCalendarDateValue(now);

/** A channel from the list, a real day from 2020 to today, 1–500 characters of text. */
export const parseHistoryEntry = (
  value: unknown,
  now = new Date(),
): { ok: true; entry: HistoryEntryInput } | { ok: false; error: HistoryEntryError } => {
  const body = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  if (!isChannel(body.channel)) return { error: "history_channel_invalid", ok: false };
  const day = typeof body.day === "string" ? body.day.trim() : "";
  if (!isCalendarDay(day) || day < EARLIEST_DAY || day > historyToday(now)) {
    return { error: "history_day_invalid", ok: false };
  }
  const text = typeof body.text === "string" ? body.text.replace(/\s+$/u, "").trim() : "";
  if (!text) return { error: "history_text_required", ok: false };
  if (text.length > HISTORY_TEXT_MAX)
    return { error: "history_text_too_long", ok: false };
  return { entry: { channel: body.channel, day, text }, ok: true };
};

/* ---------- Site events from their facts ---------- */

export type HistoryFacts = {
  /** Records the admin added by hand: the day each came in. */
  addedByHand: Date[];
  purchases: Array<{
    at: Date;
    id: string;
    invitation: boolean;
    paymentIntentId: string;
    paysInvitation: boolean;
    succeeded: boolean;
    title: string;
  }>;
  forms: Array<{
    answerId: string | null;
    at: Date;
    form: string;
    formId: string | null;
    note: string | null;
    paid: boolean;
    removedAt: Date | null;
    round: string;
  }>;
  letters: Array<{ at: Date; id: string; title: string }>;
  unsubscribedAt: Date | null;
  chatJoins: Array<{ at: Date; id: string; title: string }>;
  accessEnds: Array<{ at: Date; id: string; title: string }>;
};

const dayOf = (date: Date) => getAccountingCalendarDateValue(date);

/**
 * The person's own steps on the site. A payment that did not go through stays in the
 * purchases table only; a payment of an invitation is its own line.
 */
export const historyEventsOf = (facts: HistoryFacts): HistoryEvent[] => [
  ...facts.addedByHand.map((at, index) => ({
    day: dayOf(at),
    id: `added:${index}`,
    kind: "event" as const,
    title: "",
    type: "added" as const,
  })),
  ...facts.purchases
    .filter((purchase) => purchase.succeeded)
    .map((purchase) => ({
      day: dayOf(purchase.at),
      id: `purchase:${purchase.id}`,
      kind: "event" as const,
      purchaseRef: purchase.paymentIntentId,
      title: purchase.title,
      type: purchase.paysInvitation
        ? ("invitationPaid" as const)
        : purchase.invitation
          ? ("invitation" as const)
          : ("purchase" as const),
    })),
  ...facts.forms.map((form, index) => ({
    ...(form.answerId && form.formId
      ? { answerRef: { answerId: form.answerId, formId: form.formId } }
      : {}),
    ...(form.note?.trim() ? { answerNote: form.note.trim() } : {}),
    ...(form.removedAt ? { removedDay: dayOf(form.removedAt) } : {}),
    day: dayOf(form.at),
    id: `form:${form.answerId ?? index}`,
    kind: "event" as const,
    paid: form.paid,
    title: `${form.form}, набор «${form.round}»`,
    type: "form" as const,
  })),
  ...facts.letters.map((letter) => ({
    day: dayOf(letter.at),
    id: `letter:${letter.id}`,
    kind: "event" as const,
    title: letter.title,
    type: "letter" as const,
  })),
  ...(facts.unsubscribedAt
    ? [
        {
          day: dayOf(facts.unsubscribedAt),
          id: "unsubscribe",
          kind: "event" as const,
          title: "",
          type: "unsubscribe" as const,
        },
      ]
    : []),
  ...facts.chatJoins.map((join) => ({
    day: dayOf(join.at),
    id: `chat:${join.id}`,
    kind: "event" as const,
    title: join.title,
    type: "chat" as const,
  })),
  ...facts.accessEnds.map((end) => ({
    day: dayOf(end.at),
    id: `end:${end.id}`,
    kind: "event" as const,
    title: end.title,
    type: "accessEnd" as const,
  })),
];

/**
 * Newest first. On one day the admin's entries come first, the later one above; the
 * site's events follow in a fixed order, so the list never shuffles between reads.
 */
export const sortHistory = (items: HistoryItem[]): HistoryItem[] =>
  [...items].sort((a, b) => {
    if (a.day !== b.day) return b.day.localeCompare(a.day);
    if (a.kind !== b.kind) return a.kind === "entry" ? -1 : 1;
    if (a.kind === "entry" && b.kind === "entry") {
      return b.createdAtIso.localeCompare(a.createdAtIso);
    }
    return a.id.localeCompare(b.id);
  });

/* ---------- Words ---------- */

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

/** «20 декабря», with the year when it is not the current one: «3 марта 2025». */
export const historyDayWords = (day: string, today: string) => {
  const [year, month, date] = day.split("-").map(Number);
  const words = `${date} ${MONTHS[(month ?? 1) - 1]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${year}`;
};

/** «с марта 2025»: where the folded rest begins. */
export const historySinceWords = (day: string) => {
  const [year, month] = day.split("-").map(Number);
  return `с ${MONTHS[(month ?? 1) - 1]} ${year}`;
};

export const historyEventText = (event: HistoryEvent) => {
  switch (event.type) {
    case "purchase":
      return `Покупка: ${event.title}`;
    case "invitation":
      return `Приглашение: ${event.title}`;
    case "invitationPaid":
      return `Оплата приглашения: ${event.title}`;
    case "form":
      return `Анкета ${event.title}`;
    case "added":
      return "Добавлено вручную";
    case "letter":
      return `Письмо с сайта: ${event.title}`;
    case "unsubscribe":
      return "Отписка от писем с сайта";
    case "chat":
      return `Вход в чат: ${event.title}`;
    case "accessEnd":
      return `Закончился доступ: ${event.title}`;
  }
};

/** The quiet line under an event: a form's state and the admin's note on it. */
export const historyEventNote = (event: HistoryEvent, today: string) => {
  if (event.type !== "form") return null;
  return [
    event.paid ? "Оплачено" : "Не оплачено",
    event.removedDay
      ? `Ответы удалены ${historyDayWords(event.removedDay, today)}, осталась эта строка`
      : null,
    event.answerNote ? `Заметка к анкете: ${event.answerNote}` : null,
  ]
    .filter(Boolean)
    .join(". ");
};

/** A mailing's name in the history, from its campaign key. */
export const historyLetterTitle = (
  campaignKey: string,
  cohortTitles: ReadonlyMap<string, string>,
) => {
  if (campaignKey.startsWith("cohort_invite:")) {
    const title = cohortTitles.get(campaignKey.slice("cohort_invite:".length));
    return title ? `приглашение в ${title}` : "приглашение в новый поток";
  }
  if (campaignKey === "first_touch_sales_start") return "старт продаж First Touch";
  return "рассылка";
};
