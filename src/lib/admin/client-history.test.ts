import assert from "node:assert/strict";
import test from "node:test";

import { COHORT_INVITE_CAMPAIGN_PREFIX } from "@/lib/cohort-invite-broadcast";
import { FIRST_TOUCH_SALES_START_CAMPAIGN_KEY } from "@/lib/email-campaigns";

import {
  historyDayWords,
  type HistoryEvent,
  historyEventNote,
  historyEventsOf,
  historyEventText,
  type HistoryFacts,
  type HistoryItem,
  historyLetterTitle,
  historySinceWords,
  parseHistoryEntry,
  sortHistory,
} from "./client-history";

const NOW = new Date("2026-12-21T10:00:00Z");

const noFacts = (): HistoryFacts => ({
  accessEnds: [],
  addedByHand: [],
  chatJoins: [],
  forms: [],
  letters: [],
  purchases: [],
  unsubscribedAt: null,
});

test("an entry needs a channel from the list, a real day up to today and some text", () => {
  assert.deepEqual(
    parseHistoryEntry(
      { channel: "instagram", day: "2026-12-20", text: "  Позвала на 4.0 " },
      NOW,
    ),
    {
      entry: { channel: "instagram", day: "2026-12-20", text: "Позвала на 4.0" },
      ok: true,
    },
  );
  assert.deepEqual(
    parseHistoryEntry({ channel: "fax", day: "2026-12-20", text: "x" }, NOW),
    {
      error: "history_channel_invalid",
      ok: false,
    },
  );
  for (const day of ["2026-12-22", "2026-02-30", "2019-12-31", "20.12.2026", ""]) {
    assert.deepEqual(parseHistoryEntry({ channel: "other", day, text: "x" }, NOW), {
      error: "history_day_invalid",
      ok: false,
    });
  }
  assert.deepEqual(
    parseHistoryEntry({ channel: "email", day: "2026-12-21", text: "  " }, NOW),
    {
      error: "history_text_required",
      ok: false,
    },
  );
  assert.deepEqual(
    parseHistoryEntry(
      { channel: "email", day: "2026-12-21", text: "я".repeat(501) },
      NOW,
    ),
    { error: "history_text_too_long", ok: false },
  );
});

test("today is the Warsaw day: just after midnight there it is already the next day", () => {
  const warsawMorning = new Date("2026-12-20T23:30:00Z");
  assert.equal(
    parseHistoryEntry({ channel: "other", day: "2026-12-21", text: "x" }, warsawMorning)
      .ok,
    true,
  );
});

test("site events: failed payments stay out, invitations and their payments are their own", () => {
  const purchase = {
    at: new Date("2026-10-01T09:00:00Z"),
    invitation: false,
    paymentIntentId: "pi_1",
    paysInvitation: false,
    succeeded: true,
    title: "Online Group 3.0, Plus",
  };
  const events = historyEventsOf({
    ...noFacts(),
    purchases: [
      { ...purchase, id: "a" },
      { ...purchase, id: "b", succeeded: false },
      { ...purchase, id: "c", invitation: true },
      { ...purchase, id: "d", paysInvitation: true },
    ],
  });
  assert.deepEqual(
    events.map((event) => [event.id, event.type, event.purchaseRef]),
    [
      ["purchase:a", "purchase", "pi_1"],
      ["purchase:c", "invitation", "pi_1"],
      ["purchase:d", "invitationPaid", "pi_1"],
    ],
  );
  assert.equal(
    historyEventText(events[0] as HistoryEvent),
    "Покупка: Online Group 3.0, Plus",
  );
});

test("a form keeps its answer to open, its state and the admin's note on it", () => {
  const [live, trace] = historyEventsOf({
    ...noFacts(),
    forms: [
      {
        answerId: "ans",
        at: new Date("2026-09-10T08:00:00Z"),
        form: "Impro Room",
        formId: "frm",
        note: " оплатит в зале ",
        paid: false,
        removedAt: null,
        round: "Осень",
      },
      {
        answerId: null,
        at: new Date("2025-03-03T08:00:00Z"),
        form: "Strip Basics",
        formId: null,
        note: null,
        paid: true,
        removedAt: new Date("2026-03-03T08:00:00Z"),
        round: "Весна 2025",
      },
    ],
  }) as [HistoryEvent, HistoryEvent];
  assert.deepEqual(live.answerRef, { answerId: "ans", formId: "frm" });
  assert.equal(historyEventText(live), "Анкета Impro Room, набор «Осень»");
  assert.equal(
    historyEventNote(live, "2026-12-21"),
    "Не оплачено. Заметка к анкете: оплатит в зале",
  );
  assert.equal(trace.answerRef, undefined);
  assert.equal(
    historyEventNote(trace, "2026-12-21"),
    "Оплачено. Ответы удалены 3 марта, осталась эта строка",
  );
});

test("events take their day in Warsaw", () => {
  const [event] = historyEventsOf({
    ...noFacts(),
    letters: [{ at: new Date("2026-12-11T23:30:00Z"), id: "l", title: "рассылка" }],
  });
  assert.equal(event?.day, "2026-12-12");
});

test("newest first; on one day the admin's entries lead, the later one above", () => {
  const entry = (id: string, day: string, createdAtIso: string): HistoryItem => ({
    channel: "instagram",
    createdAtIso,
    day,
    id,
    kind: "entry",
    text: id,
  });
  const event = (id: string, day: string): HistoryItem => ({
    day,
    id,
    kind: "event",
    title: "",
    type: "letter",
  });
  const sorted = sortHistory([
    event("letter:b", "2026-12-12"),
    entry("early", "2026-12-12", "2026-12-12T08:00:00Z"),
    event("letter:a", "2026-12-12"),
    entry("late", "2026-12-12", "2026-12-12T18:00:00Z"),
    entry("newest", "2026-12-20", "2026-12-12T07:00:00Z"),
  ]);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ["newest", "late", "early", "letter:a", "letter:b"],
  );
});

test("days read as words, the year only when it is not this one", () => {
  assert.equal(historyDayWords("2026-12-20", "2026-12-21"), "20 декабря");
  assert.equal(historyDayWords("2025-03-03", "2026-12-21"), "3 марта 2025");
  assert.equal(historySinceWords("2025-03-03"), "с марта 2025");
});

test("a letter is named by its campaign, with the keys the mailings use", () => {
  const cohorts = new Map([["c1", "Online Group 4.0"]]);
  assert.equal(
    historyLetterTitle(`${COHORT_INVITE_CAMPAIGN_PREFIX}c1`, cohorts),
    "приглашение в Online Group 4.0",
  );
  assert.equal(
    historyLetterTitle(`${COHORT_INVITE_CAMPAIGN_PREFIX}gone`, cohorts),
    "приглашение в новый поток",
  );
  assert.equal(
    historyLetterTitle(FIRST_TOUCH_SALES_START_CAMPAIGN_KEY, cohorts),
    "старт продаж First Touch",
  );
  assert.equal(historyLetterTitle("something_else", cohorts), "рассылка");
});
