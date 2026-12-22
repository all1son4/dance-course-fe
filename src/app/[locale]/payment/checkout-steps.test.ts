import assert from "node:assert/strict";
import test from "node:test";

import type { PaymentCustomerFieldName } from "@/lib/checkout/payment.constants";

import {
  type CheckoutStepsState,
  getOpenStep,
  getStepAfterVerification,
  getStepEntryField,
  isStepComplete,
  resolveStepContinue,
} from "./checkout-steps";
import { getVisiblePaymentInputs } from "./payment.helpers";

type Checkout = "invitation" | "purchase" | "renewal";

const createSteps = ({
  areAllAgreementsAccepted = false,
  checkout = "purchase",
  isRenewalVerified = checkout !== "renewal",
  missing = [],
}: {
  areAllAgreementsAccepted?: boolean;
  checkout?: Checkout;
  isRenewalVerified?: boolean;
  /** The fields without an acceptable answer; every other one has it. */
  missing?: PaymentCustomerFieldName[];
} = {}): CheckoutStepsState => ({
  answers: {
    areAllAgreementsAccepted,
    isCustomerFieldValid: (name) => !missing.includes(name),
  },
  fields: getVisiblePaymentInputs({
    isInvitationCheckout: checkout === "invitation",
    isRenewalCheckout: checkout === "renewal",
    showsLessonLanguage: false,
  }),
  isRenewalVerified,
});

test("an untouched form opens on the first step with a missing answer", () => {
  assert.equal(getOpenStep(createSteps({ missing: ["email", "city"] }), null), "access");
  assert.equal(getOpenStep(createSteps({ missing: ["city"] }), null), "billing");
  // A restored draft lands straight on the payment, agreed to or not.
  assert.equal(getOpenStep(createSteps(), null), "payment");
  assert.equal(
    getOpenStep(createSteps({ areAllAgreementsAccepted: true }), null),
    "payment",
  );
});

test("a step the buyer opened stays open whatever the answers are", () => {
  assert.equal(getOpenStep(createSteps(), "access"), "access");
  assert.equal(getOpenStep(createSteps({ missing: ["email"] }), "billing"), "billing");
});

test("the payment step is done with the agreements and every field", () => {
  assert.equal(isStepComplete(createSteps(), "payment"), false);
  assert.equal(
    isStepComplete(createSteps({ areAllAgreementsAccepted: true }), "payment"),
    true,
  );
  assert.equal(
    isStepComplete(
      createSteps({ areAllAgreementsAccepted: true, missing: ["email"] }),
      "payment",
    ),
    false,
  );
});

test("only the fields a checkout asks for hold its steps", () => {
  // The other handle is not on the form, so it cannot keep the step open.
  assert.equal(isStepComplete(createSteps({ missing: ["nickname"] }), "access"), true);
  assert.equal(isStepComplete(createSteps({ missing: ["instagram"] }), "access"), false);
  assert.equal(
    isStepComplete(
      createSteps({ checkout: "invitation", missing: ["instagram", "nickname"] }),
      "access",
    ),
    true,
  );
});

test("Continue names every missing answer of its own step, in the form's order", () => {
  const steps = createSteps({ missing: ["city", "instagram", "email"] });

  assert.deepEqual(resolveStepContinue(steps, "access"), {
    invalidFields: steps.fields.filter(({ name }) =>
      ["email", "instagram"].includes(name),
    ),
    kind: "fix",
  });
});

test("Continue opens the next step that still has a question", () => {
  assert.deepEqual(resolveStepContinue(createSteps({ missing: ["city"] }), "access"), {
    kind: "open",
    step: "billing",
  });
  // Back through "Edit": the receipt details are done and are not shown again.
  assert.deepEqual(resolveStepContinue(createSteps(), "access"), {
    kind: "open",
    step: "payment",
  });
  assert.deepEqual(
    resolveStepContinue(createSteps({ areAllAgreementsAccepted: true }), "billing"),
    { kind: "open", step: "payment" },
  );
});

test("a renewal waits for Telegram even when every field is filled in", () => {
  const awaiting = createSteps({ areAllAgreementsAccepted: true, checkout: "renewal" });

  assert.equal(isStepComplete(awaiting, "access"), false);
  assert.equal(getOpenStep(awaiting, null), "access");
  // Its check ran out while the buyer was further on.
  assert.equal(getOpenStep(awaiting, "payment"), "access");
  assert.deepEqual(resolveStepContinue(awaiting, "access"), { kind: "verify" });

  const verified = { ...awaiting, isRenewalVerified: true };

  assert.equal(isStepComplete(verified, "access"), true);
  assert.equal(getOpenStep(verified, null), "payment");
});

test("after the Telegram check the buyer reviews the receipt details", () => {
  const steps = { checkout: "renewal", isRenewalVerified: true } as const;

  // Even with everything filled in from the last purchase.
  assert.equal(getStepAfterVerification(createSteps(steps)), "billing");
  assert.equal(
    getStepAfterVerification(createSteps({ ...steps, missing: ["email"] })),
    "access",
  );
});

test("a step is entered at its first open question, or at its first field", () => {
  const billing = createSteps().fields.filter((field) => field.step === "billing");

  assert.equal(getStepEntryField(createSteps(), "billing"), billing[0]);
  assert.equal(
    getStepEntryField(createSteps({ missing: [billing[1]!.name] }), "billing"),
    billing[1],
  );
  assert.equal(getStepEntryField(createSteps(), "payment"), undefined);
});
