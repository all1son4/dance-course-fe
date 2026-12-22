import type Stripe from "stripe";

import {
  type PaymentProjectionCommand,
  projectPaymentStateInTransaction,
} from "@/db/payment-projection";
import { lockPaymentRecordByIntentId } from "@/db/payment-records";
import { processNextStripeInboxEvent } from "@/db/stripe-event-inbox";
import { getManagedPaymentIntentSnapshot } from "@/lib/stripe-checkout";

import {
  applyPreparedStripeChargeSettlement,
  createStripePaymentProjectionCommand,
  getPurchaseSettlementSnapshot,
  type PreparedStripeChargeSettlement,
  prepareStripeChargeSettlement,
  type StripeSettlementSnapshot,
} from "./database-sync";
import { shouldRunPurchaseSuccessSideEffects } from "./side-effects/eligibility";
import { needsPurchaseAccessJob } from "./side-effects/purchase-access";
import {
  isSupportedStripePaymentIntentEvent,
  type PreparedStripePayment,
  prepareStripePaymentEvent,
  resolveStripePaymentEvent,
  shouldIgnoreStripeCheckoutSessionEvent,
  type StripePaymentWebhookResult,
} from "./sync";

const STRIPE_CHARGE_SETTLEMENT_EVENT_TYPES = new Set([
  "charge.succeeded",
  "charge.updated",
]);

type PreparedInboxEvent =
  | {
      kind: "charge";
      settlement: PreparedStripeChargeSettlement;
    }
  | {
      kind: "payment";
      payment: PreparedStripePayment;
      settlement: StripeSettlementSnapshot;
    }
  | {
      kind: "skipped";
    };

const toStripeEvent = (payload: Record<string, unknown>): Stripe.Event =>
  payload as unknown as Stripe.Event;

const createPurchaseOutboxJobs = ({
  event,
  handledEvent,
}: {
  event: Stripe.Event;
  handledEvent: StripePaymentWebhookResult;
}) => {
  const paymentRecord = handledEvent.paymentRecord;
  const paymentIntentId = paymentRecord.payment_intent_id.trim();

  if (
    handledEvent.skipped ||
    paymentRecord.outcome !== "succeeded" ||
    !shouldRunPurchaseSuccessSideEffects(event)
  ) {
    return [];
  }

  const sharedPayload = {
    eventType: event.type,
    paymentIntentId,
    stripeEventId: event.id,
  };

  const jobs: PaymentProjectionCommand["outboxJobs"] = [
    // Hub and Online Group purchases join the Hub period model in their own job,
    // outside the purchase transaction; the email waits for it. A payment for an
    // invitation gives no access: the invitation already did.
    ...(needsPurchaseAccessJob(paymentRecord.offer_id) &&
    !handledEvent.settlesInvitationId
      ? [
          {
            kind: "telegram_access_delivery" as const,
            payload: sharedPayload,
            provider: "internal" as const,
          },
        ]
      : []),
    {
      kind: "purchase_success_email" as const,
      payload: {
        ...sharedPayload,
        providerIdempotencyKey: `purchase-success/${paymentIntentId}`,
      },
      provider: "resend" as const,
      recipient: paymentRecord.customer_email.trim() || null,
    },
    {
      kind: "admin_telegram_alert" as const,
      payload: sharedPayload,
      provider: "telegram" as const,
    },
  ];

  return jobs;
};

const prepareInboxEvent = async ({
  event,
  stripe,
}: {
  event: Stripe.Event;
  stripe: Stripe;
}): Promise<PreparedInboxEvent> => {
  if (STRIPE_CHARGE_SETTLEMENT_EVENT_TYPES.has(event.type)) {
    return {
      kind: "charge",
      settlement: await prepareStripeChargeSettlement({ event, stripe }),
    };
  }

  if (
    !isSupportedStripePaymentIntentEvent(event.type) ||
    shouldIgnoreStripeCheckoutSessionEvent(event)
  ) {
    return { kind: "skipped" };
  }

  const payment = await prepareStripePaymentEvent(event);
  const { outcome, paymentIntentId } = getManagedPaymentIntentSnapshot(
    payment.paymentIntent,
  );

  if (!paymentIntentId.trim()) {
    throw new Error("stripe_inbox_payment_intent_id_missing");
  }

  return {
    kind: "payment",
    payment,
    settlement: await getPurchaseSettlementSnapshot({ outcome, paymentIntentId, stripe }),
  };
};

export const processNextStripeWebhookInboxJob = ({
  eventTypes,
  stripe,
}: {
  eventTypes?: string[];
  stripe: Stripe;
}) =>
  processNextStripeInboxEvent<PreparedInboxEvent>({
    eventTypes,
    prepare: (claimedEvent) =>
      prepareInboxEvent({
        event: toStripeEvent(claimedEvent.payload),
        stripe,
      }),
    project: async ({ prepared, transaction }) => {
      if (prepared.kind === "skipped") {
        return { skipped: true };
      }

      if (prepared.kind === "charge") {
        const settlement = await applyPreparedStripeChargeSettlement({
          prepared: prepared.settlement,
          transaction,
        });

        // A charge.succeeded payload is frozen before Stripe finalizes the
        // balance transaction, so when it names no transaction at all no retry
        // can ever produce the amounts — the later charge.updated carries them.
        // A named-but-unreadable transaction is a transient fetch failure and
        // stays retryable, as does a purchase row that has not landed yet.
        if (settlement.status === "pending_balance_transaction") {
          if (!settlement.stripeBalanceTransactionId) {
            return {
              paymentIntentId: settlement.paymentIntentId || null,
              purchaseId: settlement.purchaseId,
              skipped: true,
            };
          }

          throw new Error(`stripe_charge_${settlement.status}`);
        }

        if (settlement.status === "purchase_not_found") {
          throw new Error(`stripe_charge_${settlement.status}`);
        }

        return {
          paymentIntentId: settlement.paymentIntentId || null,
          purchaseId: settlement.purchaseId,
          skipped: settlement.status === "skipped",
        };
      }

      // Read here, not in prepare: the access fields the event does not carry come from
      // the stored record, and a chat join or a revocation may land in between.
      const { event, paymentIntent } = prepared.payment;
      const handledEvent = resolveStripePaymentEvent(
        prepared.payment,
        await lockPaymentRecordByIntentId(transaction, paymentIntent.id),
      );
      const { paymentRecord } = handledEvent;

      if (handledEvent.skipped) {
        return {
          outcomeSnapshot: paymentRecord.outcome,
          paymentIntentId: paymentRecord.payment_intent_id || null,
          paymentStatusSnapshot: paymentRecord.status,
          skipped: true,
        };
      }

      const command = createStripePaymentProjectionCommand({
        event,
        now: new Date(),
        outboxJobs: createPurchaseOutboxJobs({ event, handledEvent }),
        paymentIntentId: paymentRecord.payment_intent_id,
        paymentRecord,
        settlementSnapshot: prepared.settlement,
        settlesInvitationId: handledEvent.settlesInvitationId ?? null,
      });
      const projection = await projectPaymentStateInTransaction({
        command,
        transaction,
      });

      return {
        outcomeSnapshot: paymentRecord.outcome,
        paymentIntentId: paymentRecord.payment_intent_id,
        paymentStatusSnapshot: paymentRecord.status,
        purchaseId: projection.purchaseId,
      };
    },
  });
