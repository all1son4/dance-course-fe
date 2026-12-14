import type { useTranslations } from "next-intl";

import { SUPPORT_TELEGRAM_URL } from "@/constants/links";
import {
  formatCheckoutPrice,
  isInspirationHubOfferId,
  isOnlineGroupLibraryOfferId,
  type SupportedCheckoutCurrency,
} from "@/constants/sellable-products";
import { getCampaignSavings, isBlackFridayOffer } from "@/lib/black-friday";
import {
  isChoreoTutorialProduct,
  shouldNameOfferAtCheckout,
} from "@/lib/choreo-offer-presentation";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import type { CheckoutInvitation } from "@/stores/payment-store";

import type { CheckoutSummaryCardProps } from "./checkout-summary-card";
import type { PaymentStoreInstance } from "./payment.helpers";
import type { useCheckoutAnalytics } from "./use-checkout-analytics";

type Translator = ReturnType<typeof useTranslations>;
type AnalyticsCommerceProperties = ReturnType<
  typeof useCheckoutAnalytics
>["analyticsCommerceProperties"];

/**
 * The purchase as the summary bar and card show it, all but its title, and the
 * offer's own name when the checkout names it. A plain function the payment page
 * calls while it renders, so the page's observer still sees every store value.
 */
export const getCheckoutSummaryProps = ({
  analyticsCommerceProperties,
  blackFridayT,
  invitation,
  isHubDiscountCheckout,
  isPaymentSubmitting,
  isRenewalCheckout,
  paymentStore,
  productT,
  t,
}: {
  analyticsCommerceProperties: AnalyticsCommerceProperties;
  blackFridayT: Translator;
  /** The pay link of an invitation: the place it pays for, its access already open. */
  invitation: CheckoutInvitation | null;
  isHubDiscountCheckout: boolean;
  isPaymentSubmitting: boolean;
  isRenewalCheckout: boolean;
  paymentStore: PaymentStoreInstance;
  productT: Translator;
  t: Translator;
}) => {
  const handleCurrencyChange = (value: SupportedCheckoutCurrency) => {
    if (isPaymentSubmitting) {
      return;
    }

    const previousCurrency = paymentStore.selectedCurrency;
    paymentStore.setSelectedCurrency(value);

    if (previousCurrency !== value) {
      void trackAnalyticsEvent("currency_changed", {
        ...analyticsCommerceProperties,
        currency: value,
        from_currency: previousCurrency,
        to_currency: value,
        value: paymentStore.selectedPrice,
      });
    }
  };

  const isOnlineGroupCheckout =
    paymentStore.selectedProduct.code === "online-group-anna-strok";
  const isOnlineGroupPlusCheckout =
    isOnlineGroupCheckout && isOnlineGroupLibraryOfferId(paymentStore.selectedOffer.id);
  const accessNote = invitation
    ? t("invitation.summaryAccessNote")
    : isHubDiscountCheckout
      ? productT(paymentStore.selectedProduct.accessNoteKey)
      : isRenewalCheckout
        ? t(
            isOnlineGroupPlusCheckout
              ? "renewal.summaryCard.accessNotePlus"
              : "renewal.summaryCard.accessNote",
          )
        : productT(
            isOnlineGroupPlusCheckout
              ? "onlineGroupAnnaStrok.accessNotePlus"
              : paymentStore.selectedProduct.accessNoteKey,
          );
  const namedOfferLabel = shouldNameOfferAtCheckout(
    paymentStore.selectedProduct,
    paymentStore.selectedOffer.id,
  )
    ? productT(paymentStore.selectedOffer.labelKey)
    : "";
  // Black Friday 2026: the storefront catalogue marks the offers on sale.
  const campaignOffer = isBlackFridayOffer(paymentStore.selectedOffer)
    ? paymentStore.selectedOffer
    : null;
  const campaignSavings = campaignOffer ? getCampaignSavings(campaignOffer) : null;
  const summaryProps: Omit<CheckoutSummaryCardProps, "title"> = {
    amountLabel: t("summary.amountLabel"),
    campaign: campaignOffer
      ? {
          label: blackFridayT("priceLabel"),
          note: campaignSavings
            ? blackFridayT("savings", {
                amount: formatCheckoutPrice(
                  campaignSavings[paymentStore.selectedCurrency],
                  paymentStore.selectedCurrency,
                ),
              })
            : blackFridayT("hubGift"),
          prices: campaignOffer.compareAtPrices
            ? { from: campaignOffer.compareAtPrices, to: campaignOffer.prices }
            : null,
        }
      : null,
    currencyLabel: t("summary.currencyLabel"),
    // Format/choice copy belongs to the selected offer, not the shared tutorial description.
    descriptionParagraphs: paymentStore.selectedProduct.descriptionKeys
      .filter(
        (key) =>
          !isChoreoTutorialProduct(paymentStore.selectedProduct) ||
          !key.endsWith(".description.3"),
      )
      .map((paragraphKey) => ({
        key: paragraphKey,
        // A Black Friday Hub runs 16 weeks: its one line says so instead of 8.
        text:
          campaignOffer && isInspirationHubOfferId(campaignOffer.id)
            ? blackFridayT("hubSummary")
            : productT(paragraphKey),
      })),
    eyebrow: t(
      invitation
        ? "invitation.summaryEyebrow"
        : isRenewalCheckout
          ? "summary.eyebrowRenewal"
          : "summary.eyebrow",
    ),
    formattedPrice: formatCheckoutPrice(
      paymentStore.selectedPrice,
      paymentStore.selectedCurrency,
    ),
    // The access note reads as a checklist: one line per sentence.
    includes: [
      ...(invitation?.cohortTitle
        ? [t("invitation.summaryCohort", { cohort: invitation.cohortTitle })]
        : []),
      ...accessNote
        .split(/(?<=[.!?])\s+/)
        .map((sentence) => sentence.trim().replace(/\.$/, ""))
        .filter(Boolean),
    ],
    isCurrencyLocked: isPaymentSubmitting,
    isLoading: paymentStore.catalogStatus === "loading",
    // A pay link reads like a renewal: one line of what it is, not the catalogue text.
    isRenewalCheckout: isRenewalCheckout || invitation !== null,
    offerSummary: namedOfferLabel
      ? t("summary.offerLabel", { offer: namedOfferLabel })
      : null,
    onCurrencyChange: handleCurrencyChange,
    renewalDescription: t(
      invitation
        ? "invitation.summaryDescription"
        : isHubDiscountCheckout
          ? "hubDiscount.summaryDescription"
          : "renewal.summaryCard.description",
    ),
    selectedCurrency: paymentStore.selectedCurrency,
    support: {
      href: SUPPORT_TELEGRAM_URL,
      label: t("summary.support.label"),
      title: t("summary.support.title"),
    },
  };

  return { namedOfferLabel, summaryProps };
};
