import assert from "node:assert/strict";
import test from "node:test";

import { getScheduledPolishTerminalReminderPeriod } from "@/lib/polish-terminal-sales";

test("opens the Polish terminal reminder seven days before a 30-day month ends", () => {
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-09-22T21:59:59.999Z")),
    null,
  );
  assert.deepEqual(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-09-22T22:00:01.000Z")),
    {
      dateValue: "2026-09-23",
      endUtcIso: "2026-09-30T22:00:00.000Z",
      monthValue: "2026-09",
      reminderDateValue: "2026-09-23",
      startUtcIso: "2026-08-31T22:00:00.000Z",
    },
  );
});

test("uses the last calendar day for 31-day and February reminder dates", () => {
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-10-23T21:59:59.999Z")),
    null,
  );
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-10-23T22:00:00.000Z"))
      ?.reminderDateValue,
    "2026-10-24",
  );
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2028-02-21T23:00:00.000Z"))
      ?.reminderDateValue,
    "2028-02-22",
  );
});

test("gives every night of the window its own Warsaw date through month-end", () => {
  const nights = [
    "2026-09-28T02:00:00.000Z",
    "2026-09-29T02:00:00.000Z",
    // 00:30 in Warsaw on the 30th, still 29 September in UTC.
    "2026-09-29T22:30:00.000Z",
  ].map((night) => getScheduledPolishTerminalReminderPeriod(new Date(night)));

  assert.deepEqual(
    nights.map((period) => [period?.monthValue, period?.dateValue]),
    [
      ["2026-09", "2026-09-28"],
      ["2026-09", "2026-09-29"],
      ["2026-09", "2026-09-30"],
    ],
  );
});

test("closes with the month: the next month's first night reminds about nothing", () => {
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-09-30T21:59:59.999Z"))
      ?.dateValue,
    "2026-09-30",
  );
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-09-30T22:00:00.000Z")),
    null,
  );
  assert.equal(
    getScheduledPolishTerminalReminderPeriod(new Date("2026-10-01T03:00:00.000Z")),
    null,
  );
});
