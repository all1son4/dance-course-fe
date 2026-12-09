import type Stripe from "stripe";

import { findPaymentIntentIdsKnownToSite } from "@/db/stripe-reconciliation";
import { getStripeServer } from "@/lib/stripe-checkout";
import { DAY_MS } from "@/lib/time";

/** Stripe retries a webhook for about three days; the reconciliation looks as far back. */
export const STRIPE_RECONCILIATION_WINDOW_MS = 3 * DAY_MS;
/** A payment this fresh may still be on its way through the webhook. */
export const STRIPE_RECONCILIATION_GRACE_MS = 30 * 60_000;

type PaymentIntentLister = Pick<Stripe["paymentIntents"], "list">;

/**
 * The succeeded payment intents of the last three days the site never heard of: no
 * purchase and not one received event. Only a signal; the fix is to repair the
 * webhook and press «Resend» on the event in Stripe.
 */
export const findStripePaymentsMissingFromSite = async (
  now: Date,
  {
    knownIds = findPaymentIntentIdsKnownToSite,
    paymentIntents = getStripeServer()?.paymentIntents,
  }: {
    knownIds?: (ids: readonly string[]) => Promise<Set<string>>;
    paymentIntents?: PaymentIntentLister;
  } = {},
): Promise<string[]> => {
  if (!paymentIntents) throw new Error("stripe_not_configured");

  const created = {
    gte: Math.floor((now.getTime() - STRIPE_RECONCILIATION_WINDOW_MS) / 1000),
    lte: Math.floor((now.getTime() - STRIPE_RECONCILIATION_GRACE_MS) / 1000),
  };
  const succeeded: string[] = [];

  for await (const paymentIntent of paymentIntents.list({ created, limit: 100 })) {
    if (paymentIntent.status === "succeeded") succeeded.push(paymentIntent.id);
  }

  const known = await knownIds(succeeded);
  return succeeded.filter((id) => !known.has(id));
};
