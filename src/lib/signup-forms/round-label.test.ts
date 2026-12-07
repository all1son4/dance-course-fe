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

test("an offline place adds the year once the month name is taken", () => {
  // A year on, «Январь» belongs to last year's archived round.
  assert.equal(
    suggestNextRoundLabel({
      kind: "place",
      now: new Date("2027-12-10T12:00:00.000Z"),
      previousLabel: "Декабрь",
      takenLabels: ["Январь", "Февраль", "Декабрь"],
    }),
    "Январь 2028",
  );
  assert.equal(
    suggestNextRoundLabel({
      kind: "place",
      now: midNovember,
      previousLabel: "Декабрь",
      takenLabels: ["Декабрь"],
    }),
    "Январь",
  );
});

test("a year in an Online Group round's name is not its cohort number", () => {
  assert.equal(
    suggestNextRoundLabel({
      kind: "online-group",
      newestCohortTitle: "Online Group 4.0",
      now: midNovember,
      previousLabel: "Декабрь 2026",
    }),
    "4.0",
  );
  assert.equal(
    suggestNextRoundLabel({ kind: "online-group", now: midNovember, previousLabel: "4" }),
    "5.0",
  );
});
