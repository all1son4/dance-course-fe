import assert from "node:assert/strict";
import test from "node:test";

import { hasFreshmanAchievement } from "./achievements";

const now = new Date("2026-11-23T11:00:00.000Z");
const purchase = (date: string, amountMinor = 3500) => ({
  amountMinor,
  boughtAt: new Date(date),
});

test("Debut stays after more purchases if the first was within three months", () => {
  const first = purchase("2026-09-03");
  assert.equal(hasFreshmanAchievement([first], now), true);
  assert.equal(
    hasFreshmanAchievement([purchase("2026-11-22"), first, purchase("2026-10-12")], now),
    true,
  );
});

test("a recent return does not make a long-time customer a freshman", () => {
  assert.equal(
    hasFreshmanAchievement([purchase("2026-11-22"), purchase("2026-05-01")], now),
    false,
  );
});

test("free access is ignored both before the first payment and on its own", () => {
  const freeAccess = purchase("2026-01-01", 0);
  assert.equal(hasFreshmanAchievement([freeAccess, purchase("2026-11-22")], now), true);
  assert.equal(hasFreshmanAchievement([freeAccess], now), false);
  assert.equal(hasFreshmanAchievement([], now), false);
  assert.equal(hasFreshmanAchievement([purchase("2026-11-24")], now), false);
});

test("the three-month boundary uses Warsaw local time across a clock change", () => {
  assert.equal(hasFreshmanAchievement([purchase("2026-08-23T10:00:00.000Z")], now), true);
  assert.equal(
    hasFreshmanAchievement([purchase("2026-08-23T09:59:59.999Z")], now),
    false,
  );
});

test("the boundary clamps to the last day when the earlier month is shorter", () => {
  const may31 = new Date("2026-05-31T10:00:00.000Z");
  assert.equal(
    hasFreshmanAchievement([purchase("2026-02-28T11:00:00.000Z")], may31),
    true,
  );
  assert.equal(
    hasFreshmanAchievement([purchase("2026-02-28T10:59:59.999Z")], may31),
    false,
  );
});

test("a cycle of the group recorded at 0 is a first step, not free access", () => {
  // Prod, 2026-11-26: cycle 1.0 paid to Anna directly, recorded at 0 by the roster,
  // then the first standalone Hub on Black Friday. Not a debut.
  const hubDay = new Date("2026-11-26T20:19:29.000Z");
  const cycleOne = { ...purchase("2026-05-23T21:40:17.000Z", 0), cohortId: "cycle-1.0" };
  const hub = purchase("2026-11-26T20:19:29.000Z", 20000);
  assert.equal(hasFreshmanAchievement([cycleOne, hub], hubDay), false);
  // A recent cycle still makes a debut, and a cycle alone is no paid purchase.
  const recentCycle = { ...purchase("2026-11-19", 0), cohortId: "cycle-3.0" };
  assert.equal(hasFreshmanAchievement([recentCycle, hub], hubDay), true);
  assert.equal(hasFreshmanAchievement([cycleOne], hubDay), false);
});

test("an invitation paid past the site is a paid purchase, a gift or an unpaid one is not", () => {
  const invited = (invitationPayment: "gift" | "awaiting" | "paid_offsite" | null) => ({
    ...purchase("2026-11-01", 0),
    invitationPayment,
  });

  assert.equal(hasFreshmanAchievement([invited("paid_offsite")], now), true);
  for (const payment of ["gift", "awaiting", null] as const) {
    assert.equal(hasFreshmanAchievement([invited(payment)], now), false);
  }
  // Paid past the site long ago: a purchase on the site now is no first step.
  const longAgo = {
    ...purchase("2026-05-01", 0),
    invitationPayment: "paid_offsite" as const,
  };
  assert.equal(hasFreshmanAchievement([longAgo, purchase("2026-11-22")], now), false);
});

test("an invitation paid through its pay link counts as paid, like one paid past the site", () => {
  const invitation = (invitationPayment: "awaiting" | "paid_site" | "paid_offsite") => ({
    ...purchase("2026-10-01", 0),
    cohortId: "cohort-3",
    invitationPayment,
  });

  assert.equal(hasFreshmanAchievement([invitation("awaiting")], now), false);
  assert.equal(hasFreshmanAchievement([invitation("paid_site")], now), true);
  assert.equal(hasFreshmanAchievement([invitation("paid_offsite")], now), true);
});
