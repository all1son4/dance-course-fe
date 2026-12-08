import assert from "node:assert/strict";
import test from "node:test";

import type Stripe from "stripe";

import { createUsablePaymentIntent } from "./stripe-checkout";

const NOW = 1_800_000_000;

/** Stripe's create keyed by idempotency key, with intents a test can cancel. */
const fakeStripe = () => {
  const byKey = new Map<string, Stripe.PaymentIntent>();
  const canceled = new Set<string>();
  const keys: string[] = [];
  let next = 0;
  let clock = NOW;

  const api = {
    create: async (
      _params: Stripe.PaymentIntentCreateParams,
      options?: Stripe.RequestOptions,
    ) => {
      const key = options?.idempotencyKey ?? "";
      keys.push(key);
      const known = byKey.get(key);
      if (known) return known;
      next += 1;
      const created = { created: clock, id: `pi_${next}` } as Stripe.PaymentIntent;
      byKey.set(key, created);
      return created;
    },
    retrieve: async (id: string) =>
      ({
        id,
        status: canceled.has(id) ? "canceled" : "requires_payment_method",
      }) as Stripe.PaymentIntent,
  };

  return {
    api,
    cancel: (id: string) => canceled.add(id),
    keys,
    later: (seconds: number) => {
      clock += seconds;
    },
    now: () => clock,
  };
};

const PARAMS = { amount: 1500, currency: "eur" } as Stripe.PaymentIntentCreateParams;

test("a fresh intent is used as Stripe returns it", async () => {
  const stripe = fakeStripe();

  const intent = await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );

  assert.equal(intent.id, "pi_1");
  assert.deepEqual(stripe.keys, ["k"]);
});

test("a replayed intent the checkout canceled is replaced (tariff A → B → A)", async () => {
  const stripe = fakeStripe();
  await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );
  stripe.cancel("pi_1");
  stripe.later(120);

  const intent = await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );

  assert.equal(intent.id, "pi_2");
  assert.deepEqual(stripe.keys, ["k", "k", "k:after:pi_1"]);
});

test("a replayed intent still open is kept, so a double request never mints two", async () => {
  const stripe = fakeStripe();
  await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );
  stripe.later(120);

  const intent = await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );

  assert.equal(intent.id, "pi_1");
});

test("going back and forth again replaces the second canceled intent too", async () => {
  const stripe = fakeStripe();
  await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );
  stripe.cancel("pi_1");
  stripe.later(120);
  await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );
  stripe.cancel("pi_2");
  stripe.later(120);

  const intent = await createUsablePaymentIntent(
    stripe.api,
    PARAMS,
    { idempotencyKey: "k" },
    stripe.now,
  );

  assert.equal(intent.id, "pi_3");
});
