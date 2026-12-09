import { inArray, sql } from "drizzle-orm";

import { getDatabase } from "./client";
import { purchases, stripeEvents } from "./schema";

/**
 * The payment intents among `ids` the site has heard of: it holds a purchase for
 * them or received at least one Stripe event about them. An event the webhook
 * skipped on purpose (not a sale of this site) still counts, so the nightly
 * reconciliation only flags payments whose events never arrived.
 */
export const findPaymentIntentIdsKnownToSite = async (
  ids: readonly string[],
): Promise<Set<string>> => {
  if (ids.length === 0) return new Set();

  const db = getDatabase();
  const eventObjectId = sql<string>`${stripeEvents.payload} -> 'data' -> 'object' ->> 'id'`;
  // One after another: the nightly run holds a single small connection.
  const purchaseRows = await db
    .select({ id: purchases.paymentIntentId })
    .from(purchases)
    .where(inArray(purchases.paymentIntentId, [...ids]));
  const eventRows = await db
    .select({ id: stripeEvents.paymentIntentId })
    .from(stripeEvents)
    .where(inArray(stripeEvents.paymentIntentId, [...ids]));
  // A skipped event stores no payment intent id; its payload still names it.
  const payloadRows = await db
    .select({ id: eventObjectId })
    .from(stripeEvents)
    .where(inArray(eventObjectId, [...ids]));

  return new Set(
    [...purchaseRows, ...eventRows, ...payloadRows]
      .map((row) => row.id)
      .filter((id): id is string => Boolean(id)),
  );
};
