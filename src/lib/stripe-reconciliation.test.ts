import assert from "node:assert/strict";
import test from "node:test";

import type Stripe from "stripe";

import {
  findStripePaymentsMissingFromSite,
  STRIPE_RECONCILIATION_GRACE_MS,
  STRIPE_RECONCILIATION_WINDOW_MS,
} from "./stripe-reconciliation";

const NOW = new Date("2026-12-10T03:00:00.000Z");

/** A list call that records its filter and pages through the given intents. */
const lister = (intents: { id: string; status: string }[]) => {
  const calls: unknown[] = [];
  return {
    calls,
    paymentIntents: {
      list: (params: unknown) => {
        calls.push(params);
        return (async function* () {
          yield* intents;
        })();
      },
    } as unknown as Pick<Stripe["paymentIntents"], "list">,
  };
};

test("flags only succeeded payments the site has no trace of", async () => {
  const { calls, paymentIntents } = lister([
    { id: "pi_known", status: "succeeded" },
    { id: "pi_missing", status: "succeeded" },
    { id: "pi_failed", status: "requires_payment_method" },
    { id: "pi_canceled", status: "canceled" },
  ]);
  const asked: string[][] = [];

  const missing = await findStripePaymentsMissingFromSite(NOW, {
    knownIds: async (ids) => {
      asked.push([...ids]);
      return new Set(["pi_known"]);
    },
    paymentIntents,
  });

  assert.deepEqual(missing, ["pi_missing"]);
  // Only succeeded payments are looked up in the database.
  assert.deepEqual(asked, [["pi_known", "pi_missing"]]);
  assert.deepEqual(calls, [
    {
      created: {
        gte: (NOW.getTime() - STRIPE_RECONCILIATION_WINDOW_MS) / 1000,
        lte: (NOW.getTime() - STRIPE_RECONCILIATION_GRACE_MS) / 1000,
      },
      limit: 100,
    },
  ]);
});

test("the window is the three days Stripe retries a webhook, minus the last half hour", () => {
  assert.equal(STRIPE_RECONCILIATION_WINDOW_MS, 3 * 24 * 3_600_000);
  assert.equal(STRIPE_RECONCILIATION_GRACE_MS, 30 * 60_000);
});

test("a quiet stretch with no payments is not a finding", async () => {
  const { paymentIntents } = lister([]);

  assert.deepEqual(
    await findStripePaymentsMissingFromSite(NOW, {
      knownIds: async () => new Set(),
      paymentIntents,
    }),
    [],
  );
});
