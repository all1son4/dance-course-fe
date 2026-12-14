import assert from "node:assert/strict";
import test from "node:test";

import { getCheckoutBlockReason } from "@/app/[locale]/payment/payment.helpers";

const FLAGS = [
  "isCatalogUnavailable",
  "isStaleCheckoutLink",
  "isSalesClosed",
  "isRenewalUnavailable",
] as const;
const REASONS = [
  "catalog_unavailable",
  "stale_link",
  "sales_closed",
  "renewal_unavailable",
];

test("the checkout is blocked by the first true reason, in notice order", () => {
  // Every combination of the four flags: the earliest one set wins.
  for (let mask = 0; mask < 16; mask += 1) {
    const flags = Object.fromEntries(
      FLAGS.map((flag, index) => [flag, Boolean(mask & (1 << index))]),
    ) as Record<(typeof FLAGS)[number], boolean>;
    const first = FLAGS.findIndex((flag) => flags[flag]);

    assert.equal(
      getCheckoutBlockReason(flags),
      first === -1 ? null : REASONS[first],
      JSON.stringify(flags),
    );
  }
});

test("an invitation's pay link says paid or closed before anything else", () => {
  const none = {
    isCatalogUnavailable: true,
    isRenewalUnavailable: false,
    isSalesClosed: true,
    isStaleCheckoutLink: false,
  };

  assert.equal(
    getCheckoutBlockReason({ ...none, invitationState: "paid" }),
    "invitation_paid",
  );
  assert.equal(
    getCheckoutBlockReason({ ...none, invitationState: "unavailable" }),
    "invitation_unavailable",
  );
  // An open pay link is blocked only by what blocks every checkout, never closed sales:
  // the store keeps its catalogue ready, so here only the flags set below would speak.
  assert.equal(
    getCheckoutBlockReason({
      invitationState: "ready",
      isCatalogUnavailable: false,
      isRenewalUnavailable: false,
      isSalesClosed: false,
      isStaleCheckoutLink: false,
    }),
    null,
  );
});
