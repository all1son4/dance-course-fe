import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMonthComparison,
  formatDateTime,
  formatDateTimeInput,
  formatDayMonth,
  formatDayMonthTime,
  parseWarsawDateTimeInput,
  plural,
} from "@/app/admin/lib/admin.utils";

// The admin form says «По Варшаве»: the value must not depend on the device's zone.
test("a cohort start typed as Warsaw time is the same moment on every device", () => {
  assert.equal(parseWarsawDateTimeInput("2026-11-23T18:00"), "2026-11-23T17:00:00.000Z");
  assert.equal(parseWarsawDateTimeInput("2026-07-01T18:00"), "2026-07-01T16:00:00.000Z");
  assert.equal(parseWarsawDateTimeInput("not a date"), "");
});

// One rule with the Hub calendar: the autumn hour that happens twice is its first
// occurrence, the spring hour that never happens moves forward by the gap.
test("a Warsaw time typed in a clock-change hour means the same moment as in the Hub", () => {
  assert.equal(parseWarsawDateTimeInput("2026-10-25T02:30"), "2026-10-25T00:30:00.000Z");
  assert.equal(parseWarsawDateTimeInput("2026-03-29T02:30"), "2026-03-29T01:30:00.000Z");
});

test("a stored start is shown back in Warsaw time", () => {
  assert.equal(formatDateTimeInput("2026-11-23T17:00:00.000Z"), "2026-11-23T18:00");
  assert.equal(formatDateTimeInput("2026-08-10T06:00:00.000Z"), "2026-08-10T08:00");
  assert.equal(formatDateTimeInput("garbage"), "");
});

test("admin times read in Warsaw, across both DST switches", () => {
  assert.equal(formatDateTime("2026-01-05T23:30:00.000Z"), "06.01.2026, 00:30");
  assert.equal(formatDateTime("2026-03-29T00:30:00.000Z"), "29.03.2026, 01:30");
  assert.equal(formatDateTime("2026-07-01T16:05:00.000Z"), "01.07.2026, 18:05");
  assert.equal(formatDateTime("2026-10-25T01:30:00.000Z"), "25.10.2026, 02:30");
  assert.equal(formatDateTime("not a date"), "-");
});

test("Russian plural forms follow the last one and two digits", () => {
  const forms = [0, 1, 2, 5, 11, 12, 14, 21, 22, 25, 101, 111, 112].map((count) =>
    plural(count, "one", "few", "many"),
  );
  assert.deepEqual(forms, [
    "many",
    "one",
    "few",
    "many",
    "many",
    "many",
    "many",
    "one",
    "few",
    "many",
    "one",
    "many",
    "many",
  ]);
});

test("a day and time read in Warsaw", () => {
  assert.equal(formatDayMonthTime("2026-01-05T23:30:00.000Z"), "6 января в 00:30");
  assert.equal(formatDayMonthTime("2026-07-01T16:05:00.000Z"), "1 июля в 18:05");
  assert.throws(() => formatDayMonthTime("not a date"), RangeError);
});

test("a day reads in Warsaw, without the time", () => {
  assert.equal(formatDayMonth("2026-01-05T23:30:00.000Z"), "6 января");
  assert.equal(formatDayMonth("2026-07-01T16:05:00.000Z"), "1 июля");
});

test("a month compares money only when both months have Stripe fees", () => {
  const month = {
    eurTotalLabel: "",
    eurTotalMinor: 0,
    failedAttempts: 0,
    feeTotalLabel: "",
    feeTotalMinor: 300,
    grossTotalLabel: "",
    grossTotalMinor: 10_000,
    monthValue: "2026-02",
    netTotalLabel: "",
    netTotalMinor: 9_700,
    plnTotalLabel: "",
    plnTotalMinor: 10_000,
    salesCount: 5,
    settledCount: 5,
    stripeFinancialDataComplete: true,
    unconfirmedSalesCount: 0,
  };
  const previous = {
    eurTotalMinor: 0,
    grossTotalMinor: 8_000,
    monthValue: "2026-01",
    netTotalMinor: 7_800,
    plnTotalMinor: 8_000,
    salesCount: 3,
    stripeFinancialDataComplete: true,
  };

  assert.deepEqual(buildMonthComparison({ previousSummary: previous, summary: month }), {
    countDelta: 2,
    grossDelta: 2_000,
    netDelta: 1_900,
  });
  assert.deepEqual(
    buildMonthComparison({
      previousSummary: { ...previous, stripeFinancialDataComplete: false },
      summary: month,
    }),
    { countDelta: 2, grossDelta: null, netDelta: null },
  );
  assert.deepEqual(
    buildMonthComparison({
      previousSummary: { ...previous, plnTotalMinor: 0, salesCount: 0 },
      summary: month,
    }),
    { countDelta: null, grossDelta: null, netDelta: null },
  );
  assert.deepEqual(buildMonthComparison({ previousSummary: null, summary: month }), {
    countDelta: null,
    grossDelta: null,
    netDelta: null,
  });
});
