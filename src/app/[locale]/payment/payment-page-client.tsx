"use client";

import { observer } from "mobx-react-lite";
import { useLocale, useTranslations } from "next-intl";
import type { ChangeEvent, FocusEvent, FormEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { useCookieConsent } from "@/components/common/CookieConsent/CookieConsentProvider";
import type { CountryOption } from "@/constants/countries";
import {
  BIRTHDAY_DROP_PRODUCT_ID,
  getDefaultCheckoutCurrencyByLocale,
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
  PAYMENT_STEPS,
  type PaymentCustomerFieldName,
  type PaymentStep,
} from "@/lib/checkout/payment.constants";
import { getCompactSummaryTitle } from "@/lib/choreo-offer-presentation";
import { ensureLocationChangeEvents, LOCATION_CHANGE_EVENT } from "@/lib/location-change";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import { getAlternativeTariffHref } from "@/lib/public-sales";
import { prefersReducedMotion } from "@/lib/reveal";
import { StoreProvider, usePaymentStore } from "@/stores";
import type { PaymentStoreInitialization } from "@/stores/payment-store";

import { CheckoutBlockedNotice } from "./checkout-blocked-notice";
import { CHECKOUT_CONSENT_ID, CheckoutForm, getCheckoutStepId } from "./checkout-form";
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
  bringIntoViewIfNeeded,
  type CheckoutIntent,
  getCheckoutBlockReason,
  getCheckoutSelectionFromSearch,
  getVisiblePaymentInputs,
  isCheckoutLinkStale,
  pointCheckoutField,
  shouldFocusOpenedStepField,
  STEP_FOLD_DURATION_MS,
  STRIPE_INTENT_ERROR_TRANSLATION_KEYS,
} from "./payment.helpers";
import { useCheckoutAnalytics } from "./use-checkout-analytics";
import { useCheckoutDraft } from "./use-checkout-draft";
import { useCheckoutIntent } from "./use-checkout-intent";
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
  // The step the buyer opened; null until they first touch the form.
  const [openedStep, setOpenedStep] = useState<PaymentStep | null>(null);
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
    paymentStore.setValidationLocale(locale);
    paymentStore.initializeCheckoutCurrency(getDefaultCheckoutCurrencyByLocale(locale));
  }, [locale, paymentStore]);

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

    paymentStore.configureCheckoutSelection(getCheckoutSelectionFromSearch(searchParams));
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

  useCheckoutIntent({ isPaymentSubmitting, isRenewalVerified, paymentStore });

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
    if (openedStep === null && fieldStep) {
      setOpenedStep(fieldStep);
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
  const firstIncompleteField = checkoutInputFields.find(
    (field) => !paymentStore.isCustomerFieldValid(field.name),
  );
  const isStepComplete = (stepId: (typeof PAYMENT_STEPS)[number]) => {
    // A renewal is locked until Telegram confirms the account, whatever the
    // fields hold: the verify button lives in this step, so it stays open.
    if (stepId === "access" && !isRenewalVerified) {
      return false;
    }

    return stepId === "payment"
      ? paymentStore.areAllAgreementsAccepted && !firstIncompleteField
      : checkoutInputFields
          .filter((field) => field.step === stepId)
          .every((field) => paymentStore.isCustomerFieldValid(field.name));
  };
  const isCheckoutReady = PAYMENT_STEPS.every(isStepComplete);
  // Until the buyer touches the form the open step follows the data - a
  // restored draft lands straight on the payment step. From the first focus on
  // it only moves when the buyer asks ("Continue", Enter, "Edit"), so a step
  // never folds away mid-typing the moment its last field turns valid.
  const openStep: PaymentStep =
    openedStep ?? PAYMENT_STEPS.find((stepId) => !isStepComplete(stepId)) ?? "payment";
  const { checkoutSteps, progressRatio, stepText } = getCheckoutStepViews({
    checkoutInputFields,
    isCheckoutReady,
    isRenewalVerified,
    isStepComplete,
    openStep,
    paymentStore,
    t,
  });

  /**
   * Moves the buyer into a step. Its first open question takes focus only when the
   * buyer goes by keyboard (see shouldFocusOpenedStepField); the step itself takes
   * it otherwise, so a screen reader follows and no field lights up by itself. The page scrolls
   * only when the step is not already in view.
   */
  const revealStep = (stepId: PaymentStep, intent: CheckoutIntent) => {
    // After the fold/unfold has been committed, so the target is laid out.
    window.requestAnimationFrame(() => {
      const stepElement = document.getElementById(getCheckoutStepId(stepId));
      const focusTarget =
        stepId === "payment"
          ? document.getElementById(CHECKOUT_CONSENT_ID)
          : document.getElementById(
              (
                checkoutInputFields.find(
                  (field) =>
                    field.step === stepId &&
                    !paymentStore.isCustomerFieldValid(field.name),
                ) ?? checkoutInputFields.find((field) => field.step === stepId)
              )?.id ?? "",
            );

      if (shouldFocusOpenedStepField(intent)) {
        focusTarget?.focus({ preventScroll: true });
      } else {
        stepElement?.focus({ preventScroll: true });
      }
      // The step above is still folding; measured now, the target would be
      // overshot by its height. Measure once the fold has settled.
      window.setTimeout(
        () => stepElement && bringIntoViewIfNeeded(stepElement, "start"),
        prefersReducedMotion() ? 0 : STEP_FOLD_DURATION_MS,
      );
    });
  };

  const handleStepContinue = (stepId: PaymentStep, intent: CheckoutIntent) => {
    if (stepId === "access" && !isRenewalVerified) {
      // Every other field is hidden until the blue button is pressed: the only
      // thing to point at is the handle it verifies.
      paymentStore.touchCustomerField("nickname");
      pointCheckoutField("nickname", intent, paymentStore.customerErrors.nickname);
      return;
    }

    const invalidFields = checkoutInputFields.filter(
      (field) => field.step === stepId && !paymentStore.isCustomerFieldValid(field.name),
    );

    const [firstInvalidField] = invalidFields;

    if (firstInvalidField) {
      // Shows what is missing right where it is, instead of moving on.
      invalidFields.forEach((field) => paymentStore.touchCustomerField(field.name));
      pointCheckoutField(
        firstInvalidField.id,
        intent,
        paymentStore.customerErrors[firstInvalidField.name],
      );
      return;
    }

    // Coming back through "Edit", steps that are already done are not walked
    // through again.
    const nextStep =
      PAYMENT_STEPS.slice(PAYMENT_STEPS.indexOf(stepId) + 1).find(
        (laterStep) => !isStepComplete(laterStep),
      ) ?? "payment";

    if (canUseAnalytics) {
      void trackAnalyticsEvent("checkout_step_completed", {
        ...analyticsCommerceProperties,
        step: stepId,
      });
    }

    setOpenedStep(nextStep);
    revealStep(nextStep, intent);
  };

  const handleStepEdit = (stepId: PaymentStep) => {
    setOpenedStep(stepId);
    revealStep(stepId, "pointer");
  };

  // Telegram has just confirmed a renewal and may have filled the profile in:
  // the buyer is asked to check it, so the receipt details open rather than
  // jumping past them to the payment.
  const previousRenewalStatusRef = useRef(renewalStatus);
  useEffect(() => {
    const previousStatus = previousRenewalStatusRef.current;
    previousRenewalStatusRef.current = renewalStatus;

    if (previousStatus !== "verifying" || renewalStatus !== "verified") {
      return;
    }

    const isAccessFilled = checkoutInputFields
      .filter((field) => field.step === "access")
      .every((field) => paymentStore.isCustomerFieldValid(field.name));

    const nextStep = isAccessFilled ? "billing" : "access";
    setOpenedStep(nextStep);
    // Back from Telegram: on a computer the next empty field takes focus, on a
    // phone the step is only shown, the buyer taps the field when ready.
    revealStep(nextStep, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on the status change only
  }, [renewalStatus]);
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
                  // П17: the same Hub at full price, in the currency already chosen.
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
