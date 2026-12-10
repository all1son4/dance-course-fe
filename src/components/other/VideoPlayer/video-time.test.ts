import assert from "node:assert/strict";
import test from "node:test";

import { formatVideoTime, parseIsoDuration } from "./video-time";

test("the player shows minutes and two-digit seconds", () => {
  assert.equal(formatVideoTime(0), "0:00");
  assert.equal(formatVideoTime(7.9), "0:07");
  assert.equal(formatVideoTime(72), "1:12");
  assert.equal(formatVideoTime(723), "12:03");
  assert.equal(formatVideoTime(Number.NaN), "0:00");
  assert.equal(formatVideoTime(Number.POSITIVE_INFINITY), "0:00");
});

test("page video running times are read from their ISO form", () => {
  assert.equal(parseIsoDuration("PT1M3S"), 63);
  assert.equal(parseIsoDuration("PT43S"), 43);
  assert.equal(parseIsoDuration("PT1H2M"), 3720);
  assert.equal(parseIsoDuration("PT"), null);
  assert.equal(parseIsoDuration(undefined), null);
  assert.equal(parseIsoDuration("1:12"), null);
});
