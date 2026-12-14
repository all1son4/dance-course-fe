import type Stripe from "stripe";

import {
  type AccessInvitationRecord,
  type CloseInvitationCheckout,
  getInvitationCheckoutState,
  setInvitationCheckoutIntent,
  setInvitationPayment,
  withLockedInvitation,
} from "@/db/access-invitations";
import { getStripeServer } from "@/lib/stripe-checkout";

import type { InvitationPayment } from "./payment";

/*
 * The checkout of an invitation's pay link (owner, 2026-12-13): one open
 * PaymentIntent per invitation at a time. A new checkout closes the previous one;
 * one already at the bank or paid keeps the invitation, and the new one is closed
 * at once — so Stripe can take the money for an invitation only once.
 */

// Money is moving or taken: nothing may close it. `requires_action` (a 3-D Secure
// or BLIK approval still pending) takes no money until approved, so it can close.
const BUSY_STATUSES = new Set<Stripe.PaymentIntent.Status>([
  "processing",
  "requires_capture",
  "succeeded",
]);

const requireStripe = () => {
  const stripe = getStripeServer();
  if (!stripe) throw new Error("missing_secret_key");
  return stripe;
};

/** Cancels an open checkout in Stripe; "busy" when a payment through it is under way or done. */
export const closeInvitationCheckoutInStripe: CloseInvitationCheckout = async (
  paymentIntentId,
) => {
  const stripe = requireStripe();
  const readStatus = async () =>
    (await stripe.paymentIntents.retrieve(paymentIntentId)).status;

  let status: Stripe.PaymentIntent.Status;
  try {
    status = await readStatus();
  } catch (error) {
    // An intent Stripe does not know can take no money: nothing to close.
    if ((error as { code?: string }).code === "resource_missing") return "closed";
    throw error;
  }
  if (status === "canceled") return "closed";
  if (BUSY_STATUSES.has(status)) return "busy";

  try {
    await stripe.paymentIntents.cancel(paymentIntentId);
    return "closed";
  } catch (error) {
    // The person confirmed between the read and the cancel: it is theirs now.
    const latest = await readStatus();
    if (latest === "canceled") return "closed";
    if (BUSY_STATUSES.has(latest)) return "busy";
    throw error;
  }
};

export type InvitationCheckoutRefusal =
  | "invitation_invalid"
  | "invitation_paid"
  | "invitation_unavailable"
  | "invitation_payment_in_progress";

/**
 * Opens the checkout of a pay link: `mint` makes (or reuses, by its idempotency
 * key) the PaymentIntent while the invitation is locked; the previous open one is
 * closed before the new one is named.
 */
export async function openInvitationCheckout({
  mint,
  purchaseId,
}: {
  mint: (invitation: AccessInvitationRecord) => Promise<Stripe.PaymentIntent>;
  purchaseId: string;
}): Promise<
  { paymentIntent: Stripe.PaymentIntent } | { refusal: InvitationCheckoutRefusal }
> {
  return withLockedInvitation(purchaseId, async (tx, invitation) => {
    if (!invitation) return { refusal: "invitation_invalid" };

    const state = getInvitationCheckoutState(invitation);
    if (state === "paid") return { refusal: "invitation_paid" };
    if (state === "unavailable") return { refusal: "invitation_unavailable" };

    const paymentIntent = await mint(invitation);
    const previousIntentId = invitation.invitationPaymentIntentId;

    if (previousIntentId && previousIntentId !== paymentIntent.id) {
      if ((await closeInvitationCheckoutInStripe(previousIntentId)) === "busy") {
        await closeInvitationCheckoutInStripe(paymentIntent.id);
        return { refusal: "invitation_payment_in_progress" };
      }
    }

    await setInvitationCheckoutIntent(tx, {
      paymentIntentId: paymentIntent.id,
      purchaseId,
    });
    return { paymentIntent };
  });
}

/** «Оплата» changed in the journal; leaving «Оплатит позже» closes the pay link. */
export const changeInvitationPayment = ({
  payment,
  purchaseId,
}: {
  payment: InvitationPayment;
  purchaseId: string;
}) =>
  setInvitationPayment({
    closeCheckout: closeInvitationCheckoutInStripe,
    payment,
    purchaseId,
  });
