import assert from "node:assert/strict";
import test from "node:test";

import {
  INITIAL_AGREEMENTS,
  INITIAL_CUSTOMER_DATA,
  type PaymentAgreementState,
} from "@/lib/checkout/payment.constants";
import {
  CHECKOUT_AGREEMENT_VERSIONS,
  CHECKOUT_CONSENT_METADATA_KEYS,
  CHECKOUT_CONSENT_SCHEMA_VERSION,
  CHECKOUT_CONSENT_SOURCE,
  CHECKOUT_PRIVACY_POLICY_VERSION,
  createCheckoutConsentMetadata,
  hasWithdrawalWaiver,
  parseCheckoutConsentEvidence,
  validateCheckoutCustomerAndConsent,
} from "@/lib/checkout-consent";

const ACCEPTED_AGREEMENTS = Object.fromEntries(
  Object.keys(INITIAL_AGREEMENTS).map((fieldName) => [fieldName, true]),
) as PaymentAgreementState;

const VALID_CUSTOMER_DATA = {
  ...INITIAL_CUSTOMER_DATA,
  address: "  Main Street 1 ",
  city: " Warsaw ",
  country: "pl",
  email: " Buyer@Example.com ",
  fullName: " Anna Test ",
  instagram: "anna.test",
  lessonLanguage: "EN",
  postalCode: " 00-001 ",
};

test("[BEH-CHECKOUT-01] validates the same customer fields and four agreements on the server", () => {
  const result = validateCheckoutCustomerAndConsent({
    agreements: ACCEPTED_AGREEMENTS,
    checkoutLocale: "en",
    contactField: "instagram",
    customerData: VALID_CUSTOMER_DATA,
  });

  assert.equal(result.valid, true);

  if (!result.valid) {
    return;
  }

  assert.deepEqual(result.agreements, ACCEPTED_AGREEMENTS);
  assert.deepEqual(result.customerData, {
    address: "Main Street 1",
    city: "Warsaw",
    country: "PL",
    email: "Buyer@Example.com",
    fullName: "Anna Test",
    instagram: "anna.test",
    lessonLanguage: "en",
    nickname: "",
    postalCode: "00-001",
  });
});

test("a renewal is validated on its Telegram handle, a regular checkout on Instagram", () => {
  const renewalData = { ...VALID_CUSTOMER_DATA, instagram: "", nickname: "@anna_test" };

  assert.equal(
    validateCheckoutCustomerAndConsent({
      agreements: ACCEPTED_AGREEMENTS,
      checkoutLocale: "en",
      contactField: "nickname",
      customerData: renewalData,
    }).valid,
    true,
  );
  assert.deepEqual(
    validateCheckoutCustomerAndConsent({
      agreements: ACCEPTED_AGREEMENTS,
      checkoutLocale: "en",
      contactField: "instagram",
      customerData: renewalData,
    }),
    { errorCode: "invalid_customer_data", valid: false },
  );
});

test("a page opened before the Instagram field still renews", () => {
  const oldPageData: Record<string, unknown> = {
    ...VALID_CUSTOMER_DATA,
    nickname: "@anna_test",
  };
  delete oldPageData.instagram;

  assert.equal(
    validateCheckoutCustomerAndConsent({
      agreements: ACCEPTED_AGREEMENTS,
      checkoutLocale: "en",
      contactField: "nickname",
      customerData: oldPageData,
    }).valid,
    true,
  );
});

test("rejects missing consent and invalid customer input", () => {
  for (const fieldName of Object.keys(ACCEPTED_AGREEMENTS) as Array<
    keyof PaymentAgreementState
  >) {
    assert.deepEqual(
      validateCheckoutCustomerAndConsent({
        agreements: {
          ...ACCEPTED_AGREEMENTS,
          [fieldName]: false,
        },
        checkoutLocale: "en",
        contactField: "instagram",
        customerData: VALID_CUSTOMER_DATA,
      }),
      {
        errorCode: "required_consent_missing",
        valid: false,
      },
    );
  }

  assert.deepEqual(
    validateCheckoutCustomerAndConsent({
      agreements: ACCEPTED_AGREEMENTS,
      checkoutLocale: "en",
      contactField: "instagram",
      customerData: {
        ...VALID_CUSTOMER_DATA,
        email: "not-an-email",
      },
    }),
    {
      errorCode: "invalid_customer_data",
      valid: false,
    },
  );
  assert.deepEqual(
    validateCheckoutCustomerAndConsent({
      agreements: ACCEPTED_AGREEMENTS,
      checkoutLocale: "en",
      contactField: "instagram",
      customerData: {
        ...VALID_CUSTOMER_DATA,
        fullName: 42,
      },
    }),
    {
      errorCode: "invalid_customer_data",
      valid: false,
    },
  );
});

test("round-trips a versioned consent snapshot through Stripe metadata", () => {
  const acceptedAt = new Date("2026-08-08T20:00:00.000Z");
  const metadata = {
    checkout_currency: "eur",
    checkout_locale: "en",
    checkout_session_id: "checkout_safe08",
    offer_id: "off_safe08",
    product_id: "prd_safe08",
    ...createCheckoutConsentMetadata({
      agreements: ACCEPTED_AGREEMENTS,
    }),
  };
  const evidence = parseCheckoutConsentEvidence({
    acceptedAt,
    metadata,
    paymentIntentId: "pi_safe08",
  });

  assert.deepEqual(evidence, {
    acceptedAt,
    agreements: ACCEPTED_AGREEMENTS,
    agreementVersions: CHECKOUT_AGREEMENT_VERSIONS,
    checkoutLocale: "en",
    checkoutSessionId: "checkout_safe08",
    currency: "eur",
    offerExternalId: "off_safe08",
    paymentIntentId: "pi_safe08",
    privacyPolicyVersion: CHECKOUT_PRIVACY_POLICY_VERSION,
    productExternalId: "prd_safe08",
    schemaVersion: CHECKOUT_CONSENT_SCHEMA_VERSION,
    source: CHECKOUT_CONSENT_SOURCE,
  });

  assert.equal(
    parseCheckoutConsentEvidence({
      acceptedAt,
      metadata: {
        ...metadata,
        [CHECKOUT_CONSENT_METADATA_KEYS.privacyPolicyAcknowledgement]: "false",
      },
      paymentIntentId: "pi_safe08",
    }),
    null,
  );
  assert.equal(
    parseCheckoutConsentEvidence({
      acceptedAt,
      metadata: {
        ...metadata,
        [CHECKOUT_CONSENT_METADATA_KEYS.schemaVersion]: "",
      },
      paymentIntentId: "pi_safe08",
    }),
    null,
  );
});

test("the purchase email confirms only a consent given at our own checkout", () => {
  const metadata = createCheckoutConsentMetadata({
    agreements: {
      digitalContentAgreement: true,
      immediateAccessConsent: true,
      privacyPolicyAcknowledgement: true,
      withdrawalNoticeAcknowledgement: true,
    },
  });

  assert.equal(hasWithdrawalWaiver(metadata), true);
  // A Stripe Payment Link (a private lesson) carries no consent of ours.
  assert.equal(hasWithdrawalWaiver({}), false);
  assert.equal(
    hasWithdrawalWaiver({
      ...metadata,
      [CHECKOUT_CONSENT_METADATA_KEYS.withdrawalNoticeAcknowledgement]: "false",
    }),
    false,
  );
});
