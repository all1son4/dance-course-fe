import assert from "node:assert/strict";
import { test } from "node:test";

import { FESTIVE_ENABLED, FESTIVE_ENDS_AT, isFestive } from "./festive";

test("the holiday look ends by itself at midnight after 31 January, Warsaw time", () => {
  assert.equal(isFestive(new Date("2027-01-31T23:59:59+01:00")), FESTIVE_ENABLED);
  assert.equal(isFestive(FESTIVE_ENDS_AT), false);
  assert.equal(FESTIVE_ENDS_AT.toISOString(), "2027-01-31T23:00:00.000Z");
});
