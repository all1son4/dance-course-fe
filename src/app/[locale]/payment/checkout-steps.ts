import {
  PAYMENT_STEPS,
  type PaymentFieldStep,
  type PaymentStep,
} from "@/lib/checkout/payment.constants";

import type { CheckoutInputField, PaymentStoreInstance } from "./payment.helpers";

/*
 * The rules of the checkout's steps: which are done, which one is open and where
 * "Continue" leads. The page draws the steps, useCheckoutSteps moves the buyer.
 */

type CheckoutStepField = Pick<CheckoutInputField, "id" | "name"> & {
  step: PaymentFieldStep;
};

export type CheckoutStepsState<Field extends CheckoutStepField = CheckoutStepField> = {
  /** The store itself, so every rule reads the answers as they are now. */
  answers: Pick<
    PaymentStoreInstance,
    "areAllAgreementsAccepted" | "isCustomerFieldValid"
  >;
  /** The fields this checkout asks, in the order it asks them. */
  fields: readonly Field[];
  isRenewalVerified: boolean;
};

/**
 * A renewal is locked until Telegram confirms the account, whatever the fields
 * hold: the verify button lives in this step, so it stays open.
 */
const isAwaitingVerification = (
  { isRenewalVerified }: CheckoutStepsState,
  stepId: PaymentStep,
) => stepId === "access" && !isRenewalVerified;

const getInvalidFields = <Field extends CheckoutStepField>(
  { answers, fields }: CheckoutStepsState<Field>,
  stepId: PaymentStep,
) =>
  fields.filter(
    (field) => field.step === stepId && !answers.isCustomerFieldValid(field.name),
  );

export const isStepComplete = (state: CheckoutStepsState, stepId: PaymentStep) => {
  if (isAwaitingVerification(state, stepId)) {
    return false;
  }

  return stepId === "payment"
    ? state.answers.areAllAgreementsAccepted &&
        state.fields.every((field) => state.answers.isCustomerFieldValid(field.name))
    : getInvalidFields(state, stepId).length === 0;
};

/**
 * Until the buyer touches the form the open step follows the data - a restored
 * draft lands straight on the payment step. From the first focus on it only moves
 * when the buyer asks ("Continue", Enter, "Edit"), so a step never folds away
 * mid-typing the moment its last field turns valid. A renewal whose check has run
 * out goes back to the Telegram button, the only way on.
 */
export const getOpenStep = (
  state: CheckoutStepsState,
  openedStep: PaymentStep | null,
): PaymentStep =>
  isAwaitingVerification(state, "access")
    ? "access"
    : (openedStep ??
      PAYMENT_STEPS.find((stepId) => !isStepComplete(state, stepId)) ??
      "payment");

/** What "Continue" does: asks for the Telegram check, for the missing answers, or moves on. */
export const resolveStepContinue = <Field extends CheckoutStepField>(
  state: CheckoutStepsState<Field>,
  stepId: PaymentStep,
):
  | { kind: "fix"; invalidFields: [Field, ...Field[]] }
  | { kind: "open"; step: PaymentStep }
  | { kind: "verify" } => {
  if (isAwaitingVerification(state, stepId)) {
    return { kind: "verify" };
  }

  const [firstInvalidField, ...otherInvalidFields] = getInvalidFields(state, stepId);

  if (firstInvalidField) {
    return { invalidFields: [firstInvalidField, ...otherInvalidFields], kind: "fix" };
  }

  // Coming back through "Edit", steps that are already done are not walked
  // through again.
  const laterSteps = PAYMENT_STEPS.slice(PAYMENT_STEPS.indexOf(stepId) + 1);

  return {
    kind: "open",
    step: laterSteps.find((laterStep) => !isStepComplete(state, laterStep)) ?? "payment",
  };
};

/**
 * Telegram has just confirmed a renewal and may have filled the profile in: the
 * buyer is asked to check it, so the receipt details open rather than jumping past
 * them to the payment.
 */
export const getStepAfterVerification = (state: CheckoutStepsState): PaymentStep =>
  getInvalidFields(state, "access").length === 0 ? "billing" : "access";

/** The first open question of a step, or its first field when all are answered. */
export const getStepEntryField = <Field extends CheckoutStepField>(
  state: CheckoutStepsState<Field>,
  stepId: PaymentStep,
): Field | undefined =>
  getInvalidFields(state, stepId)[0] ??
  state.fields.find((field) => field.step === stepId);
