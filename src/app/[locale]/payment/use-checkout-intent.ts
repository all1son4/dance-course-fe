"use client";

import { useEffect, useRef } from "react";

import { useRouter } from "@/i18n/navigation";
import { BLACK_FRIDAY_ENDS_AT, isBlackFridayOffer } from "@/lib/black-friday";

import {
  PAYMENT_INTENT_CREATION_DELAY_MS,
  type PaymentStoreInstance,
} from "./payment.helpers";

/**
 * The Stripe intent behind the payment form: minted once the form has settled,
 * cancelled when the buyer leaves, and the catalogue reloaded when the price it
 * was minted for moves.
 */
export const useCheckoutIntent = ({
  isPaymentSubmitting,
  isRenewalVerified,
  paymentStore,
}: {
  isPaymentSubmitting: boolean;
  isRenewalVerified: boolean;
  paymentStore: PaymentStoreInstance;
}) => {
  useEffect(() => {
    if (!paymentStore.canShowStripe || !isRenewalVerified) {
      return;
    }

    // Let the last keystroke/checkbox update settle before creating a billable Stripe
    // intent, reducing the chance of immediately canceling stale intents.
    const timeoutId = window.setTimeout(() => {
      void paymentStore.ensureStripePaymentIntent(paymentStore.selectedCurrency);
    }, PAYMENT_INTENT_CREATION_DELAY_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [
    paymentStore,
    paymentStore.canShowStripe,
    isRenewalVerified,
    paymentStore.selectedOfferId,
    paymentStore.selectedProductId,
    paymentStore.selectedCurrency,
    paymentStore.customerData.email,
    paymentStore.customerData.fullName,
    paymentStore.customerData.instagram,
    paymentStore.customerData.nickname,
    paymentStore.customerData.address,
    paymentStore.customerData.city,
    paymentStore.customerData.postalCode,
    paymentStore.customerData.country,
    paymentStore.customerData.lessonLanguage,
    paymentStore.renewalCampaignSlug,
    // A reloaded catalogue with new terms has dropped the intent: mint the new one.
    paymentStore.selectedPrice,
    paymentStore.selectedOffer.campaign,
  ]);

  // Leaving the checkout cancels the intents it minted - unless a payment is
  // under way. Stripe keeps `processing` intents cancellable, so cancelling
  // here could void a payment the buyer has already confirmed. The store goes
  // with the page; a language switch has already handed its form on.
  const isPaymentSubmittingRef = useRef(isPaymentSubmitting);
  // eslint-disable-next-line react-hooks/refs -- the cleanup and the timer below read the last render's value
  isPaymentSubmittingRef.current = isPaymentSubmitting;

  useEffect(() => {
    return () => {
      paymentStore.clearStripeIntentState(!isPaymentSubmittingRef.current);
    };
  }, [paymentStore]);

  // The page reloads its catalogue when the server priced the offer differently,
  // and when Black Friday ends, as the rest of the site does: the buyer sees the
  // current price before paying. Never under a payment already under way.
  const router = useRouter();
  const isOnCampaignOffer = isBlackFridayOffer(paymentStore.selectedOffer);

  useEffect(() => {
    if (paymentStore.isOfferOutdated) {
      router.refresh();
    }
  }, [paymentStore.isOfferOutdated, router]);

  useEffect(() => {
    if (!isOnCampaignOffer) {
      return;
    }

    const interval = window.setInterval(() => {
      if (
        Date.now() >= BLACK_FRIDAY_ENDS_AT.getTime() &&
        !isPaymentSubmittingRef.current
      ) {
        window.clearInterval(interval);
        router.refresh();
      }
    }, 1_000);

    return () => {
      window.clearInterval(interval);
    };
  }, [isOnCampaignOffer, router]);
};
