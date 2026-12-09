import type Stripe from "stripe";

import { createStripePaymentProjectionCommand } from "@/app/api/stripe/webhook/_lib/database-sync";
import { getDatabase } from "@/db/client";
import { projectPaymentStateInTransaction } from "@/db/payment-projection";
import type { PaymentRecordSnapshot } from "@/lib/payment-record";

/** Writes a payment record through the projection the Stripe inbox worker runs. */
export const projectPayment = (paymentRecord: PaymentRecordSnapshot) =>
  getDatabase().transaction((transaction) =>
    projectPaymentStateInTransaction({
      command: createStripePaymentProjectionCommand({
        // Not payment_intent.succeeded: no Stripe customer and no sale time.
        event: {
          data: { object: {} },
          livemode: false,
          type: "checkout.session.completed",
        } as Stripe.Event,
        now: new Date(),
        paymentIntentId: paymentRecord.payment_intent_id,
        paymentRecord,
        settlementSnapshot: {
          settlementAmountMinor: null,
          settlementCurrency: null,
          stripeBalanceTransactionId: null,
          stripeExchangeRate: null,
          stripeFeeAmountMinor: null,
          stripeNetAmountMinor: null,
        },
      }),
      transaction,
    }),
  );
