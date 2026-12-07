import assert from "node:assert/strict";
import test from "node:test";

import { formatSignupClosesAt } from "./closing-date";

// December is winter time in Warsaw: UTC+1.
test("an end in the middle of a day shows its time", () => {
  const closesAt = new Date("2026-12-10T19:00:00.000Z");
  assert.equal(formatSignupClosesAt(closesAt, "ru"), "10 декабря в 20:00");
  assert.equal(formatSignupClosesAt(closesAt, "en"), "December 10 at 8:00 PM");
});

test("an end at midnight shows the day before, the last one to sign up", () => {
  const midnight = new Date("2026-12-10T23:00:00.000Z");
  assert.equal(formatSignupClosesAt(midnight, "ru"), "10 декабря");
  assert.equal(formatSignupClosesAt(midnight, "pl"), "10 grudnia");
});

test("an end at the last minute of a day shows the day alone", () => {
  const lastMinute = new Date("2026-12-10T22:59:00.000Z");
  assert.equal(formatSignupClosesAt(lastMinute, "ru"), "10 декабря");
  assert.equal(formatSignupClosesAt(lastMinute, "en"), "December 10");
});
