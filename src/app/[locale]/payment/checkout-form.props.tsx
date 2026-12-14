import type { useTranslations } from "next-intl";
import type { ChangeEvent, ReactNode } from "react";

import EmailSuggestion from "@/components/common/EmailSuggestion";
import type { CountryOption } from "@/constants/countries";
import {
  PAYMENT_CHECKBOXES,
  PAYMENT_LESSON_LANGUAGE_OPTIONS,
  PAYMENT_STEPS,
  type PaymentAgreementFieldName,
  type PaymentCustomerFieldName,
  type PaymentInputConfig,
  type PaymentStep,
} from "@/lib/checkout/payment.constants";
import { getEmailSuggestion } from "@/lib/email-suggestion";
import { trackAnalyticsEvent, trackCtaClick } from "@/lib/mixpanel-analytics";

import type {
  CheckoutFormField,
  CheckoutFormProps,
  CheckoutStepView,
} from "./checkout-form";
import { AgreementLink } from "./page.styles";
import {
  type CheckoutAgreement,
  getCheckoutEnterKeyHint,
  type PaymentStoreInstance,
} from "./payment.helpers";
import type { StripePaymentTabsProps } from "./StripePaymentTabs";
import type { useCheckoutAnalytics } from "./use-checkout-analytics";

/*
 * What the payment page hands the checkout form. Plain functions the page calls
 * while it renders, so the page's observer still sees every store value they read.
 */

type Translator = ReturnType<typeof useTranslations>;
type AnalyticsCommerceProperties = ReturnType<
  typeof useCheckoutAnalytics
>["analyticsCommerceProperties"];

/** The form's fields as the buyer sees them: label, hint, error, tick and value. */
export const getCheckoutInputFields = ({
  countryOptions,
  isTypingEmail,
  paymentStore,
  t,
  visiblePaymentInputs,
}: {
  countryOptions: CountryOption[];
  isTypingEmail: boolean;
  paymentStore: PaymentStoreInstance;
  t: Translator;
  visiblePaymentInputs: PaymentInputConfig[];
}): CheckoutFormField[] => {
  const lessonLanguageOptions = PAYMENT_LESSON_LANGUAGE_OPTIONS.map((option) => ({
    label: t(option.labelKey),
    value: option.value,
  }));

  const applyEmailSuggestion = (suggestedEmail: string) => {
    paymentStore.setCustomerField("email", suggestedEmail);
    paymentStore.touchCustomerField("email");
  };

  const getInputSelectOptions = (fieldName: PaymentCustomerFieldName) => {
    if (fieldName === "country") {
      return countryOptions;
    }

    if (fieldName === "lessonLanguage") {
      return lessonLanguageOptions;
    }

    return undefined;
  };

  const emailSuggestion = getEmailSuggestion(paymentStore.customerData.email ?? "", {
    isTyping: isTypingEmail,
  });
  const getInputHint = (fieldName: PaymentCustomerFieldName, hintKey?: string) => {
    if (fieldName === "email" && emailSuggestion) {
      return (
        <EmailSuggestion
          label={t("inputs.email.suggestion")}
          onApply={applyEmailSuggestion}
          suggestion={emailSuggestion}
        />
      );
    }

    // A pay link sends no access: the email gets the payment and its invoice.
    if (fieldName === "email" && paymentStore.invitation) {
      return t("invitation.emailHint");
    }

    return hintKey ? t(hintKey) : undefined;
  };

  return visiblePaymentInputs.map((inputConfig, index) => {
    const value = paymentStore.customerData[inputConfig.name] ?? "";

    return {
      ...inputConfig,
      enterKeyHint: getCheckoutEnterKeyHint(index, visiblePaymentInputs.length),
      errorMessage: paymentStore.customerErrors[inputConfig.name] ?? "",
      hint: getInputHint(inputConfig.name, inputConfig.hintKey),
      // The language select starts filled in; a tick there would claim
      // work the buyer has not done.
      isComplete:
        inputConfig.name !== "lessonLanguage" &&
        value.trim().length > 0 &&
        paymentStore.isCustomerFieldValid(inputConfig.name),
      label: t(inputConfig.labelKey),
      placeholder: t(inputConfig.placeholderKey),
      selectOptions: getInputSelectOptions(inputConfig.name),
      value,
    };
  });
};

/** The steps as the form draws them, and how far the buyer has come. */
export const getCheckoutStepViews = ({
  checkoutInputFields,
  isCheckoutReady,
  isRenewalVerified,
  isStepComplete,
  openStep,
  paymentStore,
  t,
}: {
  checkoutInputFields: CheckoutFormField[];
  isCheckoutReady: boolean;
  isRenewalVerified: boolean;
  isStepComplete: (stepId: PaymentStep) => boolean;
  openStep: PaymentStep;
  paymentStore: PaymentStoreInstance;
  t: Translator;
}) => {
  const openStepIndex = PAYMENT_STEPS.indexOf(openStep);
  const getStepSummary = (stepId: PaymentStep) => {
    if (stepId === "payment") {
      return t("steps.payment.summary");
    }

    const values = checkoutInputFields
      .filter((field) => field.step === stepId)
      .map((field) =>
        field.selectOptions
          ? (field.selectOptions.find((option) => option.value === field.value)?.label ??
            "")
          : field.value.trim(),
      )
      .filter(Boolean);

    return values.join(", ");
  };
  const checkoutSteps: CheckoutStepView[] = PAYMENT_STEPS.map((stepId, index) => ({
    // Before Telegram confirms a renewal there is nowhere to continue to.
    canContinue: stepId !== "access" || isRenewalVerified,
    id: stepId,
    isOpen: stepId === openStep,
    meta: stepId === "payment" ? t("steps.payment.meta") : "",
    number: index + 1,
    state: stepId === openStep ? "current" : isStepComplete(stepId) ? "done" : "upcoming",
    summary: getStepSummary(stepId),
    // A renewal opens on the Telegram check, so the first step says so; once
    // confirmed it is the usual "where to send your access". A pay link sends an
    // invoice, not an access.
    title: t(
      stepId === "access" && !isRenewalVerified
        ? "steps.access.titleVerify"
        : stepId === "access" && paymentStore.invitation
          ? "steps.access.titleInvitation"
          : `steps.${stepId}.title`,
    ),
  }));
  const stepText =
    isCheckoutReady && openStep === "payment"
      ? t("progress.ready")
      : t("progress.step", { current: openStepIndex + 1, total: PAYMENT_STEPS.length });
  // The bar moves with every answered question, not only per step: each field
  // the buyer has to fill counts once, the agreements count once more.
  const progressItems = [
    ...checkoutInputFields
      .filter((field) => field.name !== "lessonLanguage")
      .map((field) => paymentStore.isCustomerFieldValid(field.name)),
    paymentStore.areAllAgreementsAccepted,
  ];
  const progressRatio =
    progressItems.filter(Boolean).length / Math.max(progressItems.length, 1);

  return { checkoutSteps, progressRatio, stepText };
};

/** The payment step's agreements, the one box that accepts them all, and their changes. */
export const getCheckoutConsentProps = ({
  analyticsCommerceProperties,
  canUseAnalytics,
  isRenewalCheckout,
  isRenewalVerified,
  paymentStore,
  t,
}: {
  analyticsCommerceProperties: AnalyticsCommerceProperties;
  canUseAnalytics: boolean;
  isRenewalCheckout: boolean;
  isRenewalVerified: boolean;
  paymentStore: PaymentStoreInstance;
  t: Translator;
}): Pick<
  CheckoutFormProps,
  "agreements" | "consentCopy" | "onAcceptAllChange" | "onAgreementChange"
> => {
  const handleAcceptAllChange = (isAccepted: boolean) => {
    PAYMENT_CHECKBOXES.forEach(({ name }) => paymentStore.setAgreement(name, isAccepted));

    if (canUseAnalytics) {
      void trackAnalyticsEvent("checkout_agreement_changed", {
        ...analyticsCommerceProperties,
        agreement_name: "all",
        is_accepted: isAccepted,
      });
    }
  };

  const handleAgreementChange = (
    fieldName: PaymentAgreementFieldName,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    paymentStore.setAgreement(fieldName, event.target.checked);

    if (canUseAnalytics) {
      void trackAnalyticsEvent("checkout_agreement_changed", {
        ...analyticsCommerceProperties,
        agreement_name: fieldName,
        is_accepted: event.target.checked,
      });
    }
  };

  const privacyPolicyLink = (chunks: ReactNode) => (
    <AgreementLink
      href="/privacy-policy"
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        event.stopPropagation();
        void trackCtaClick(
          { id: "privacy_policy", placement: "checkout_agreement" },
          "/privacy-policy",
        );
      }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {chunks}
    </AgreementLink>
  );
  const checkoutAgreements: CheckoutAgreement[] = PAYMENT_CHECKBOXES.map(
    (checkboxConfig) => ({
      checked: paymentStore.agreements[checkboxConfig.name],
      disabled: isRenewalCheckout && !isRenewalVerified,
      formName: checkboxConfig.formName,
      name: checkboxConfig.name,
      placeholder:
        checkboxConfig.name === "privacyPolicyAcknowledgement"
          ? t.rich(checkboxConfig.placeholderKey, { link: privacyPolicyLink })
          : t(checkboxConfig.placeholderKey),
    }),
  );
  const consentCopy = {
    acceptAll: (
      <>
        <b>{t("agreements.acceptAll.title")}</b>
        {t.rich("agreements.acceptAll.summary", { link: privacyPolicyLink })}
      </>
    ),
    hideAll: t("agreements.acceptAll.hide"),
    showAll: t("agreements.acceptAll.show", { count: PAYMENT_CHECKBOXES.length }),
  };

  return {
    agreements: checkoutAgreements,
    consentCopy,
    onAcceptAllChange: handleAcceptAllChange,
    onAgreementChange: handleAgreementChange,
  };
};

/** The intent, the billing details and the result page's facts for the Stripe form. */
export const getStripePaymentTabsProps = ({
  isRenewalCheckout,
  paymentStore,
  renewalSlug,
  setIsPaymentSubmitting,
}: {
  isRenewalCheckout: boolean;
  paymentStore: PaymentStoreInstance;
  renewalSlug: string;
  setIsPaymentSubmitting: StripePaymentTabsProps["onSubmittingChange"];
}): StripePaymentTabsProps => ({
  allPaymentIntentIds: Object.values(paymentStore.stripePaymentIntentIds),
  billingAddressLine1: paymentStore.customerData.address,
  billingCity: paymentStore.customerData.city,
  billingCountry: paymentStore.customerData.country,
  billingEmail: paymentStore.customerData.email,
  billingName: paymentStore.customerData.fullName.trim(),
  billingPostalCode: paymentStore.customerData.postalCode,
  checkoutSessionId: paymentStore.checkoutSessionId,
  clientSecret: paymentStore.stripeClientSecret,
  hasIntentError: Boolean(paymentStore.stripeIntentError),
  isUpdating: paymentStore.isStripeIntentUpdating,
  onSubmittingChange: setIsPaymentSubmitting,
  paymentIntentId: paymentStore.stripePaymentIntentId,
  resultCurrency: paymentStore.selectedCurrency,
  resultOfferId: paymentStore.selectedOfferId,
  resultOfferCode: paymentStore.selectedOffer.code,
  resultProductId: paymentStore.selectedProductId,
  resultProductCode: paymentStore.selectedProduct.code,
  resultRenewalSlug: renewalSlug || undefined,
  resultValue: paymentStore.selectedPrice,
  isRenewalCheckout,
});
