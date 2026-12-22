import { useEffect, useRef } from "react";

import { PAYMENT_STEPS, type PaymentStep } from "@/lib/checkout/payment.constants";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import { prefersReducedMotion } from "@/lib/reveal";

import {
  CHECKOUT_CONSENT_ID,
  type CheckoutFormField,
  getCheckoutStepId,
} from "./checkout-form";
import {
  type CheckoutStepsState,
  getOpenStep,
  getStepAfterVerification,
  getStepEntryField,
  isStepComplete,
  resolveStepContinue,
} from "./checkout-steps";
import {
  bringIntoViewIfNeeded,
  type CheckoutIntent,
  type PaymentStoreInstance,
  pointCheckoutField,
  type RenewalStatus,
  shouldFocusOpenedStepField,
  STEP_FOLD_DURATION_MS,
} from "./payment.helpers";
import type { useCheckoutAnalytics } from "./use-checkout-analytics";

type UseCheckoutStepsOptions = {
  analyticsCommerceProperties: ReturnType<
    typeof useCheckoutAnalytics
  >["analyticsCommerceProperties"];
  canUseAnalytics: boolean;
  checkoutInputFields: CheckoutFormField[];
  isRenewalVerified: boolean;
  paymentStore: PaymentStoreInstance;
  renewalStatus: RenewalStatus;
};

/** The open step and the buyer's moves between steps; the rules are in checkout-steps. */
export const useCheckoutSteps = ({
  analyticsCommerceProperties,
  canUseAnalytics,
  checkoutInputFields,
  isRenewalVerified,
  paymentStore,
  renewalStatus,
}: UseCheckoutStepsOptions) => {
  // Kept by the store, so a language switch leaves the same step open.
  const { openedStep, setOpenedStep } = paymentStore;
  const steps: CheckoutStepsState<CheckoutFormField> = {
    answers: paymentStore,
    fields: checkoutInputFields,
    isRenewalVerified,
  };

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

      if (shouldFocusOpenedStepField(intent)) {
        const focusTargetId =
          stepId === "payment"
            ? CHECKOUT_CONSENT_ID
            : getStepEntryField(steps, stepId)?.id;

        document.getElementById(focusTargetId ?? "")?.focus({ preventScroll: true });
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
    const next = resolveStepContinue(steps, stepId);

    if (next.kind === "verify") {
      // Every other field is hidden until the blue button is pressed: the only
      // thing to point at is the handle it verifies.
      paymentStore.touchCustomerField("nickname");
      pointCheckoutField("nickname", intent, paymentStore.customerErrors.nickname);
      return;
    }

    if (next.kind === "fix") {
      const [firstInvalidField] = next.invalidFields;

      // Shows what is missing right where it is, instead of moving on.
      next.invalidFields.forEach((field) => paymentStore.touchCustomerField(field.name));
      pointCheckoutField(
        firstInvalidField.id,
        intent,
        paymentStore.customerErrors[firstInvalidField.name],
      );
      return;
    }

    if (canUseAnalytics) {
      void trackAnalyticsEvent("checkout_step_completed", {
        ...analyticsCommerceProperties,
        step: stepId,
      });
    }

    setOpenedStep(next.step);
    revealStep(next.step, intent);
  };

  const handleStepEdit = (stepId: PaymentStep) => {
    setOpenedStep(stepId);
    revealStep(stepId, "pointer");
  };

  const previousRenewalStatusRef = useRef(renewalStatus);
  useEffect(() => {
    const previousStatus = previousRenewalStatusRef.current;
    previousRenewalStatusRef.current = renewalStatus;

    if (previousStatus !== "verifying" || renewalStatus !== "verified") {
      return;
    }

    const nextStep = getStepAfterVerification(steps);
    setOpenedStep(nextStep);
    // Back from Telegram: on a computer the next empty field takes focus, on a
    // phone the step is only shown, the buyer taps the field when ready.
    revealStep(nextStep, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on the status change only
  }, [renewalStatus]);

  return {
    handleStepContinue,
    handleStepEdit,
    isCheckoutReady: PAYMENT_STEPS.every((stepId) => isStepComplete(steps, stepId)),
    isStepComplete: (stepId: PaymentStep) => isStepComplete(steps, stepId),
    openStep: getOpenStep(steps, openedStep),
  };
};
