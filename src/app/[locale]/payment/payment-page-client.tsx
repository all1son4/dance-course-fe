"use client";

import { observer } from "mobx-react-lite";
import { useLocale, useTranslations } from "next-intl";
import type { ChangeEvent, FocusEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { useCookieConsent } from "@/components/common/CookieConsent/CookieConsentProvider";
import type { CountryOption } from "@/constants/countries";
import {
  BIRTHDAY_DROP_PRODUCT_ID,
  getResolvedCheckoutCurrency,
  INSPIRATION_HUB_DISCOUNT_SLUG,
} from "@/constants/sellable-products";
import {
  applyBirthdayPopupSignal,
  getBirthdayPopupState,
  isBirthdayOfferId,
  saveBirthdayPopupState,
} from "@/lib/birthday-popup";
import {
  PAYMENT_INPUTS,
  type PaymentCustomerFieldName,
} from "@/lib/checkout/payment.constants";
import { getCompactSummaryTitle } from "@/lib/choreo-offer-presentation";
import { ensureLocationChangeEvents, LOCATION_CHANGE_EVENT } from "@/lib/location-change";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import { getAlternativeTariffHref } from "@/lib/public-sales";
import { StoreProvider, usePaymentStore } from "@/stores";
import type { PaymentStoreInitialization } from "@/stores/payment-store";

import { CheckoutBlockedNotice } from "./checkout-blocked-notice";
import { CheckoutForm } from "./checkout-form";
import {
  getCheckoutConsentProps,
  getCheckoutInputFields,
  getCheckoutStepViews,
  getStripePaymentTabsProps,
} from "./checkout-form.props";
import { CheckoutHeading } from "./checkout-heading";
import { CheckoutSummaryBar, CheckoutSummaryCard } from "./checkout-summary-card";
import { getCheckoutSummaryProps } from "./checkout-summary-card.props";
import { HubDiscountNotEligible } from "./hub-discount-not-eligible";
import {
  InteractiveBox,
  PaymentSection,
  SummaryBoxDesktop,
  SummaryBoxMobile,
} from "./page.styles";
import {
  getCheckoutBlockReason,
  getCheckoutSelectionFromSearch,
  getVisiblePaymentInputs,
  isCheckoutLinkStale,
  STRIPE_INTENT_ERROR_TRANSLATION_KEYS,
} from "./payment.helpers";
import { useCheckoutAnalytics } from "./use-checkout-analytics";
import { useCheckoutDraft } from "./use-checkout-draft";
import { useCheckoutIntent } from "./use-checkout-intent";
import { useCheckoutSteps } from "./use-checkout-steps";
import { useTelegramRenewal } from "./use-telegram-renewal";

type PaymentPageProps = {
  countryOptions: CountryOption[];
  initialSearchKey: string;
};

const PaymentPage = observer(function PaymentPage({
  countryOptions,
  initialSearchKey,
}: PaymentPageProps) {
  const paymentStore = usePaymentStore();
  const { canUseAnalytics, canUseFunctionalStorage } = useCookieConsent();
  const locale = useLocale();
  const t = useTranslations("PaymentPage");
  const commonT = useTranslations("Common");
  const stripeT = useTranslations("StripePaymentTabs");
  const blackFridayT = useTranslations("BlackFriday.checkout");
  const productT = useTranslations("SellableProducts");
  const [searchKey, setSearchKey] = useState(initialSearchKey);
  // Stripe is confirming: the customer data it was minted for must not move.
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  // The email hint holds back an ending still being typed ("gmail.co").
  const [isTypingEmail, setIsTypingEmail] = useState(false);
  const isChoreoProduct = paymentStore.selectedProduct.type === "choreo";
  // The drop ships one Telegram channel with both languages inside, so a
  // language choice on its checkout would be meaningless noise.
  const showsLessonLanguage =
    isChoreoProduct && paymentStore.selectedProduct.id !== BIRTHDAY_DROP_PRODUCT_ID;
  const selectedProductTitle = productT(paymentStore.selectedProduct.titleKey);
  const checkoutTitleKey = paymentStore.selectedProduct.checkoutTitleKey;
  const renewalSlug = new URLSearchParams(searchKey).get("renewal")?.trim() ?? "";
  const isRenewalCheckout = Boolean(renewalSlug);
  const isHubDiscountCheckout = renewalSlug === INSPIRATION_HUB_DISCOUNT_SLUG;
  // The pay link of an invitation: its own product and tariff, closed sales or not.
  const { invitation } = paymentStore;
  const isInvitationCheckout = invitation !== null;
  // A product may name itself for the checkout - the drop is sold under its
  // campaign name, not the track in quotes. Otherwise the wide card keeps the
  // full title and the narrow one falls back to the quoted short name.
  const checkoutTitle = checkoutTitleKey ? productT(checkoutTitleKey) : "";
  const summaryCardTitle = checkoutTitle || selectedProductTitle;
  const selectedProductCompactTitle =
    checkoutTitle || getCompactSummaryTitle(selectedProductTitle);
  const visiblePaymentInputs = getVisiblePaymentInputs({
    isInvitationCheckout,
    isRenewalCheckout,
    showsLessonLanguage,
  });
  const {
    isRenewalUnavailable: isRenewalLinkUnavailable,
    renewalClientId,
    renewalNonce,
    renewalStatus,
    renewalStatusText,
    renewalStatusTone,
    verifyTelegramRenewal,
  } = useTelegramRenewal({
    locale,
    paymentStore,
    renewalSlug,
    t,
  });
  const isRenewalUnavailable =
    isRenewalLinkUnavailable ||
    paymentStore.stripeIntentError === "renewal_campaign_inactive" ||
    paymentStore.stripeIntentError === "renewal_payment_context_mismatch";
  const isRenewalVerified = !isRenewalCheckout || renewalStatus === "verified";

  // A stale or mistyped link must not silently sell the default product: when
  // the requested product or offer is missing from the authoritative catalogue,
  // the form gives way to an honest notice pointing at the current offerings.
  const requestedSelection = new URLSearchParams(searchKey);
  const isStaleCheckoutLink =
    paymentStore.hasAuthoritativeCatalog &&
    !isRenewalCheckout &&
    !isInvitationCheckout &&
    isCheckoutLinkStale({
      products: paymentStore.sellableProducts,
      productId: requestedSelection.get("product") ?? "",
      offerId: requestedSelection.get("offer") ?? "",
    });
  const checkoutBlockReason = getCheckoutBlockReason({
    invitationState: invitation?.state ?? null,
    isCatalogUnavailable: paymentStore.isCatalogUnavailable,
    isRenewalUnavailable,
    isSalesClosed: paymentStore.isSalesClosed,
    isStaleCheckoutLink,
  });
  const isCheckoutBlocked = checkoutBlockReason !== null;
  const alternativeTariffHref = paymentStore.isSalesClosed
    ? getAlternativeTariffHref(
        paymentStore.selectedProduct,
        paymentStore.selectedOffer.id,
      )
    : null;
  const canRevealStripe =
    paymentStore.canShowStripe && isRenewalVerified && !isCheckoutBlocked;
  const stripeIntentErrorText = paymentStore.isCatalogUnavailable
    ? stripeT("errors.catalogUnavailable")
    : paymentStore.stripeIntentError
      ? stripeT(
          STRIPE_INTENT_ERROR_TRANSLATION_KEYS[paymentStore.stripeIntentError] ??
            "errors.paymentIntentRequestFailed",
        )
      : "";
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    ensureLocationChangeEvents();

    const syncSearchKey = () => {
      setSearchKey(window.location.search);
    };

    syncSearchKey();
    window.addEventListener(LOCATION_CHANGE_EVENT, syncSearchKey);

    return () => {
      window.removeEventListener(LOCATION_CHANGE_EVENT, syncSearchKey);
    };
  }, []);

  useEffect(() => {
    // A pay link's selection is its invitation's, set by the server.
    if (paymentStore.invitation) return;

    const searchParams = new URLSearchParams(searchKey);
    const selection = getCheckoutSelectionFromSearch(searchParams);

    // A renewal link that names no product leaves the selection to its campaign, so
    // the product taken over on a language switch does not blink into the default one.
    if (selection.productId || !searchParams.get("renewal")) {
      paymentStore.configureCheckoutSelection(selection);
    }
    paymentStore.setRenewalCampaignSlug(searchParams.get("renewal"));
  }, [paymentStore, searchKey]);

  const { analyticsCommerceProperties, trackFieldCompleted, trackFieldStarted } =
    useCheckoutAnalytics({
      canRevealStripe,
      canUseAnalytics,
      isRenewalCheckout,
      isRenewalUnavailable,
      isStaleCheckoutLink,
      paymentStore,
    });

  // Reaching checkout for the campaign offer counts as "thinking about it": the
  // birthday popup observes the reaction cooldown even if the payment is dropped.
  useEffect(() => {
    const offerId = new URLSearchParams(searchKey).get("offer");

    if (!offerId || !isBirthdayOfferId(offerId)) {
      return;
    }

    saveBirthdayPopupState(
      applyBirthdayPopupSignal(getBirthdayPopupState(), "checkout_started", new Date()),
      canUseFunctionalStorage,
    );
  }, [canUseFunctionalStorage, searchKey]);

  useEffect(() => {
    const searchParams = new URLSearchParams(searchKey);
    const queryCurrency = searchParams.get("currency");

    if (!queryCurrency) {
      return;
    }

    const nextCurrency = getResolvedCheckoutCurrency(queryCurrency);
    paymentStore.setSelectedCurrency(nextCurrency);
  }, [paymentStore, searchKey]);

  useCheckoutDraft({ canUseFunctionalStorage, locale, paymentStore });

  useCheckoutIntent({
    isPaymentSubmitting,
    // The nonce comes with the server's word on the check.
    isRenewalVerified: isRenewalVerified && (!isRenewalCheckout || renewalNonce !== ""),
    paymentStore,
  });

  const handleRetryPaymentPreparation = () => {
    void paymentStore.retryStripePaymentIntent();
  };

  const handleInputChange = (
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const fieldName = event.target.name as PaymentCustomerFieldName;
    const { value } = event.target;

    if (fieldName === "nickname") {
      // The field draws the "@" itself and shows the handle without it.
      const handle = value.replace(/^@+/, "");
      paymentStore.setCustomerField(fieldName, handle ? `@${handle}` : "");
      return;
    }

    if (fieldName === "instagram") {
      // Same "@" drawn by the field; Instagram handles are stored without it.
      paymentStore.setCustomerField(fieldName, value.replace(/^@+/, ""));
      return;
    }

    paymentStore.setCustomerField(fieldName, value);
  };

  const handleInputFocus = (event: FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
    const fieldName = event.currentTarget.name as PaymentCustomerFieldName;
    if (fieldName === "email") setIsTypingEmail(true);
    const fieldStep = PAYMENT_INPUTS.find((input) => input.name === fieldName)?.step;

    // The first touch pins the open step; from here on only the buyer moves it.
    if (paymentStore.openedStep === null && fieldStep) {
      paymentStore.setOpenedStep(fieldStep);
    }

    trackFieldStarted(fieldName);
  };

  const handleInputBlur = (event: FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
    const fieldName = event.currentTarget.name as PaymentCustomerFieldName;
    if (fieldName === "email") setIsTypingEmail(false);
    // Settles the value into its normalized form and validates it.
    paymentStore.touchCustomerField(fieldName);

    trackFieldCompleted(fieldName, event.currentTarget.value);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    // Enter inside a details step means "continue", not "submit everything".
    if (openStep !== "payment") {
      // Enter in the last field: the buyer is typing, focus may follow.
      handleStepContinue(openStep, "keyboard");
      return;
    }

    void trackAnalyticsEvent("checkout_form_submitted", analyticsCommerceProperties);
    paymentStore.validateCustomerForm();

    const invalidFields = Object.keys(paymentStore.customerErrors);
    const invalidAgreements = Object.entries(paymentStore.agreements)
      .filter(([, isAccepted]) => !isAccepted)
      .map(([agreement]) => agreement);
    const renewalVerificationRequired = !isRenewalVerified;

    if (
      invalidFields.length > 0 ||
      invalidAgreements.length > 0 ||
      renewalVerificationRequired
    ) {
      void trackAnalyticsEvent("checkout_validation_failed", {
        ...analyticsCommerceProperties,
        invalid_agreements: invalidAgreements,
        invalid_fields: invalidFields,
        renewal_verification_required: renewalVerificationRequired,
      });
    }
  };

  const checkoutInputFields = getCheckoutInputFields({
    countryOptions,
    isTypingEmail,
    paymentStore,
    t,
    visiblePaymentInputs,
  });
  const {
    handleStepContinue,
    handleStepEdit,
    isCheckoutReady,
    isStepComplete,
    openStep,
  } = useCheckoutSteps({
    analyticsCommerceProperties,
    canUseAnalytics,
    checkoutInputFields,
    isRenewalVerified,
    paymentStore,
    renewalStatus,
  });
  const { checkoutSteps, progressRatio, stepText } = getCheckoutStepViews({
    checkoutInputFields,
    isCheckoutReady,
    isRenewalVerified,
    isStepComplete,
    openStep,
    paymentStore,
    t,
  });

  const consentProps = getCheckoutConsentProps({
    analyticsCommerceProperties,
    canUseAnalytics,
    isRenewalCheckout,
    isRenewalVerified,
    paymentStore,
    t,
  });
  const { namedOfferLabel, summaryProps } = getCheckoutSummaryProps({
    analyticsCommerceProperties,
    blackFridayT,
    invitation,
    isHubDiscountCheckout,
    isPaymentSubmitting,
    isRenewalCheckout,
    paymentStore,
    productT,
    t,
  });
  const stripeProps = getStripePaymentTabsProps({
    isRenewalCheckout,
    paymentStore,
    renewalSlug,
    setIsPaymentSubmitting,
  });

  return (
    <PaymentSection>
      <InteractiveBox>
        <CheckoutHeading
          invitation={invitation}
          isCheckoutBlocked={isCheckoutBlocked}
          isCheckoutReady={isCheckoutReady}
          isHubDiscountCheckout={isHubDiscountCheckout}
          isRenewalCheckout={isRenewalCheckout}
          progressRatio={progressRatio}
          stepText={stepText}
        />
        {/* With an invalid link the selected product is just the fallback, so
            showing its summary next to the notice would mislead. */}
        {!isCheckoutBlocked && (
          <SummaryBoxMobile>
            <CheckoutSummaryBar
              {...summaryProps}
              progressRatio={progressRatio}
              stepText={stepText}
              title={
                namedOfferLabel
                  ? `${selectedProductCompactTitle} · ${namedOfferLabel}`
                  : selectedProductCompactTitle
              }
            />
          </SummaryBoxMobile>
        )}
        {checkoutBlockReason ? (
          <CheckoutBlockedNotice
            alternativeTariffHref={alternativeTariffHref}
            analyticsCommerceProperties={analyticsCommerceProperties}
            invitation={invitation}
            reason={checkoutBlockReason}
            selectedProductCompactTitle={selectedProductCompactTitle}
          />
        ) : (
          <CheckoutForm
            {...consentProps}
            canRevealStripe={canRevealStripe}
            fields={checkoutInputFields}
            isPersonalDataLocked={isPaymentSubmitting}
            isRenewalCheckout={isRenewalCheckout}
            isRenewalVerified={isRenewalVerified}
            onInputBlur={handleInputBlur}
            onInputChange={handleInputChange}
            onInputFocus={handleInputFocus}
            onSubmit={handleSubmit}
            paymentLockedCopy={{
              text: t("paymentLocked.text"),
              title: t("paymentLocked.title"),
            }}
            renewal={{
              clientId: renewalClientId,
              nonce: renewalNonce,
              onVerify: verifyTelegramRenewal,
              status: renewalStatus,
              statusText:
                isHubDiscountCheckout && renewalStatus === "not_member" ? (
                  // The same Hub at full price, in the currency already chosen.
                  <HubDiscountNotEligible paymentStore={paymentStore} />
                ) : (
                  renewalStatusText
                ),
              statusTone: renewalStatusTone,
            }}
            onRetryPaymentPreparation={
              paymentStore.stripeIntentError ? handleRetryPaymentPreparation : undefined
            }
            retryLabel={commonT("tryAgain")}
            onStepContinue={handleStepContinue}
            onStepEdit={handleStepEdit}
            stepCopy={{ continue: t("steps.continue"), edit: t("steps.edit") }}
            steps={checkoutSteps}
            stripeIntentErrorText={stripeIntentErrorText}
            stripeProps={stripeProps}
            verifyLabel={t("renewal.buttons.verify")}
          />
        )}
      </InteractiveBox>
      {!isCheckoutBlocked && (
        <SummaryBoxDesktop>
          <CheckoutSummaryCard {...summaryProps} title={summaryCardTitle} />
        </SummaryBoxDesktop>
      )}
    </PaymentSection>
  );
});

export default function PaymentRouteClient({
  countryOptions,
  initialSearchKey,
  paymentInitialization,
}: {
  countryOptions: CountryOption[];
  initialSearchKey: string;
  paymentInitialization: PaymentStoreInitialization;
}) {
  return (
    <StoreProvider paymentInitialization={paymentInitialization}>
      <PaymentPage countryOptions={countryOptions} initialSearchKey={initialSearchKey} />
    </StoreProvider>
  );
}
