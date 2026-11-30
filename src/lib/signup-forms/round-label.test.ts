import assert from "node:assert/strict";
import test from "node:test";

import { suggestFirstRoundLabel, suggestNextRoundLabel } from "./round-label";

// 30 November 2026, 23:30 UTC is already 1 December in Warsaw.
const lateNovemberUtc = new Date("2026-11-30T23:30:00.000Z");
const midNovember = new Date("2026-11-15T12:00:00.000Z");

test("the Online Group counts cohorts", () => {
  assert.equal(
    suggestFirstRoundLabel({
      kind: "online-group",
      newestCohortTitle: "Online Group 4.0",
      now: midNovember,
    }),
    "4.0",
  );
  assert.equal(suggestFirstRoundLabel({ kind: "online-group", now: midNovember }), "1.0");
  assert.equal(
    suggestNextRoundLabel({
      kind: "online-group",
      now: midNovember,
      previousLabel: "4.0",
    }),
    "5.0",
  );
  // A newer cohort already exists: the round follows it, not the old label.
  assert.equal(
    suggestNextRoundLabel({
      kind: "online-group",
      newestCohortTitle: "Online Group 6.0",
      now: midNovember,
      previousLabel: "4.0",
    }),
    "6.0",
  );
});

test("an offline place counts Warsaw months", () => {
  assert.equal(suggestFirstRoundLabel({ kind: "place", now: midNovember }), "Ноябрь");
  assert.equal(
    suggestFirstRoundLabel({ kind: "place", now: lateNovemberUtc }),
    "Декабрь",
  );
  assert.equal(
    suggestNextRoundLabel({ kind: "place", now: midNovember, previousLabel: "Декабрь" }),
    "Январь",
  );
  assert.equal(
    suggestNextRoundLabel({
      kind: "place",
      now: midNovember,
      previousLabel: "Набор весны",
    }),
    "Ноябрь",
  );
});

test("any other form counts months with the year", () => {
  assert.equal(
    suggestFirstRoundLabel({ kind: "other", now: midNovember }),
    "Ноябрь 2026",
  );
  assert.equal(
    suggestNextRoundLabel({
      kind: "other",
      now: midNovember,
      previousLabel: "Декабрь 2026",
    }),
    "Январь 2027",
  );
  assert.equal(
    suggestNextRoundLabel({ kind: "other", now: midNovember, previousLabel: "март" }),
    "Апрель 2026",
  );
});
