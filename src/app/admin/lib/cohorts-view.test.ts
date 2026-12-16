import assert from "node:assert/strict";
import test from "node:test";

import { describeInvitedPayments } from "./cohorts-view";

test("the invited of a cohort by how they paid: only what there is, nothing without a mark", () => {
  const line = (
    invited: number,
    awaiting: number,
    gift: number,
    paidOffsite: number,
    paidSite = 0,
  ) =>
    describeInvitedPayments({
      invitedParticipants: invited,
      invitedPayments: { awaiting, gift, paidOffsite, paidSite },
    });

  assert.equal(line(0, 0, 0, 0), "");
  assert.equal(line(4, 0, 0, 0), "");
  assert.equal(
    line(6, 1, 3, 2),
    "Среди приглашённых: 3 подарка, 2 оплачены вне сайта, 1 оплатит позже.",
  );
  assert.equal(
    line(7, 2, 0, 5),
    "Среди приглашённых: 5 оплачено вне сайта, 2 оплатят позже.",
  );
  assert.equal(line(3, 0, 1, 0), "Среди приглашённых: 1 подарок, 2 без отметки.");
  // Paid later through the pay link: counted apart from the admin's own marks.
  assert.equal(
    line(4, 1, 0, 1, 2),
    "Среди приглашённых: 2 оплачены на сайте, 1 оплачено вне сайта, 1 оплатит позже.",
  );
});
