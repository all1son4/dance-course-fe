import { createHash } from "node:crypto";

import Stripe from "stripe";

import { normalizeInstagramUsername } from "@/lib/checkout/payment.constants";
import { bodyText, normalizeCheckoutSessionId } from "@/lib/http-security";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY ?? "";
let stripeServer: Stripe | null = null;

export type ManagedPaymentIntentOutcome =
  "succeeded" | "processing" | "requires_action" | "failed" | "canceled";
export type CheckoutLocale = "ru" | "en" | "pl";
export type CheckoutLessonLanguage = "ru" | "en";

export type ManagedPaymentIntentSnapshot = {
  amount: number;
  currency: string;
  lastPaymentErrorCode: string | null;
  lastPaymentErrorMessage: string | null;
  outcome: ManagedPaymentIntentOutcome;
  paymentIntentId: string;
  status: Stripe.PaymentIntent.Status;
};
type CheckoutOwnedPaymentIntentErrorCode =
  | "missing_checkout_session_id"
  | "missing_payment_intent_id"
  | "payment_intent_access_denied";
type CheckoutOwnedPaymentIntentResult =
  | {
      errorCode: CheckoutOwnedPaymentIntentErrorCode;
      paymentIntent?: never;
      status: 400 | 403;
    }
  | {
      errorCode?: never;
      paymentIntent: Stripe.PaymentIntent;
      status?: never;
    };

export const normalizePaymentIntentId = (value: unknown) => {
  const normalizedValue = bodyText(value);

  if (normalizedValue.length > 128) {
    return "";
  }

  return /^pi_[A-Za-z0-9]+$/u.test(normalizedValue) ? normalizedValue : "";
};

export const getResolvedCheckoutLocale = (
  locale: string | null | undefined,
): CheckoutLocale => {
  const normalizedLocale = (locale ?? "").trim().toLowerCase();

  if (normalizedLocale.startsWith("en")) {
    return "en";
  }

  if (normalizedLocale.startsWith("pl")) {
    return "pl";
  }

  return "ru";
};

export const getResolvedCheckoutLessonLanguage = (
  lessonLanguage: string | null | undefined,
): CheckoutLessonLanguage => {
  const normalizedValue = (lessonLanguage ?? "").trim().toLowerCase();

  if (normalizedValue.startsWith("en")) {
    return "en";
  }

  return "ru";
};

const trimAndCollapseSpaces = (value: string | null | undefined) =>
  (value ?? "").replace(/\s+/g, " ").trim();

export type PaymentIntentCustomerData = {
  address: string;
  city: string;
  country: string;
  email: string;
  fullName: string;
  instagram: string;
  lessonLanguage: CheckoutLessonLanguage;
  nickname: string;
  postalCode: string;
};

export const normalizePaymentIntentCustomerData = (customerData: {
  address?: string;
  city?: string;
  country?: string;
  email?: string;
  fullName?: string;
  instagram?: string;
  lessonLanguage?: string;
  nickname?: string;
  postalCode?: string;
}): PaymentIntentCustomerData => {
  const normalizedAddress = trimAndCollapseSpaces(customerData.address).slice(0, 160);
  const normalizedCity = trimAndCollapseSpaces(customerData.city).slice(0, 80);
  const normalizedCountry = trimAndCollapseSpaces(customerData.country)
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
  const normalizedEmail = trimAndCollapseSpaces(customerData.email)
    .toLowerCase()
    .slice(0, 254);
  const normalizedFullName = trimAndCollapseSpaces(customerData.fullName).slice(0, 100);
  const normalizedInstagram = normalizeInstagramUsername(customerData.instagram ?? "")
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, 30);
  const normalizedNickname = trimAndCollapseSpaces(customerData.nickname)
    .replace(/\s+/g, "")
    .replace(/[^A-Za-z0-9_@]/g, "")
    .slice(0, 33);
  const normalizedPostalCode = trimAndCollapseSpaces(customerData.postalCode).slice(
    0,
    24,
  );
  const normalizedLessonLanguage = getResolvedCheckoutLessonLanguage(
    customerData.lessonLanguage,
  );

  return {
    address: normalizedAddress,
    city: normalizedCity,
    country: normalizedCountry,
    email: normalizedEmail,
    fullName: normalizedFullName,
    instagram: normalizedInstagram,
    lessonLanguage: normalizedLessonLanguage,
    nickname: normalizedNickname,
    postalCode: normalizedPostalCode,
  };
};

export const createPaymentIntentIdempotencyKey = ({
  checkoutSessionId,
  contextKey,
  currency,
  customerData,
  offerId,
  productId,
}: {
  checkoutSessionId: string;
  contextKey?: string;
  currency: string;
  customerData: {
    address?: string;
    city?: string;
    country?: string;
    email?: string;
    fullName?: string;
    instagram?: string;
    lessonLanguage?: string;
    nickname?: string;
    postalCode?: string;
  };
  offerId: string;
  productId: string;
}) => {
  const checkoutFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        address: customerData.address?.trim() ?? "",
        city: customerData.city?.trim() ?? "",
        contextKey: contextKey?.trim() ?? "",
        country: customerData.country?.trim().toUpperCase() ?? "",
        email: customerData.email?.trim().toLowerCase() ?? "",
        fullName: customerData.fullName?.trim() ?? "",
        instagram: customerData.instagram?.trim() ?? "",
        lessonLanguage: getResolvedCheckoutLessonLanguage(customerData.lessonLanguage),
        nickname: customerData.nickname?.trim() ?? "",
        postalCode: customerData.postalCode?.trim() ?? "",
      }),
    )
    .digest("hex")
    .slice(0, 24);

  return [
    "payment-intent",
    checkoutSessionId,
    currency,
    productId,
    offerId,
    checkoutFingerprint,
  ].join(":");
};

export const getManagedPaymentIntentOutcome = (
  status: Stripe.PaymentIntent.Status,
): ManagedPaymentIntentOutcome => {
  switch (status) {
    case "succeeded":
      return "succeeded";
    case "canceled":
      return "canceled";
    case "requires_payment_method":
      return "failed";
    case "processing":
    case "requires_capture":
      return "processing";
    case "requires_action":
    case "requires_confirmation":
    default:
      return "requires_action";
  }
};

export const getManagedPaymentIntentSnapshot = (
  paymentIntent: Stripe.PaymentIntent,
): ManagedPaymentIntentSnapshot => ({
  amount: paymentIntent.amount,
  currency: paymentIntent.currency,
  lastPaymentErrorCode: paymentIntent.last_payment_error?.code ?? null,
  lastPaymentErrorMessage: paymentIntent.last_payment_error?.message ?? null,
  outcome: getManagedPaymentIntentOutcome(paymentIntent.status),
  paymentIntentId: paymentIntent.id,
  status: paymentIntent.status,
});

export const getCheckoutOwnedPaymentIntent = async ({
  checkoutSessionId,
  paymentIntentId,
  stripe,
}: {
  checkoutSessionId?: string;
  paymentIntentId?: string;
  stripe: Stripe;
}): Promise<CheckoutOwnedPaymentIntentResult> => {
  const normalizedPaymentIntentId = normalizePaymentIntentId(paymentIntentId);
  const normalizedCheckoutSessionId = normalizeCheckoutSessionId(checkoutSessionId);

  if (!normalizedPaymentIntentId) {
    return {
      errorCode: "missing_payment_intent_id",
      status: 400,
    };
  }

  if (!normalizedCheckoutSessionId) {
    return {
      errorCode: "missing_checkout_session_id",
      status: 400,
    };
  }

  const paymentIntent = await stripe.paymentIntents.retrieve(normalizedPaymentIntentId);
  const paymentIntentCheckoutSessionId = normalizeCheckoutSessionId(
    paymentIntent.metadata.checkout_session_id,
  );

  // Status polling and cancellation are client-callable endpoints. The checkout
  // session id in Stripe metadata binds the intent to the browser checkout session.
  if (
    !paymentIntentCheckoutSessionId ||
    paymentIntentCheckoutSessionId !== normalizedCheckoutSessionId
  ) {
    return {
      errorCode: "payment_intent_access_denied",
      status: 403,
    };
  }

  return {
    paymentIntent,
  };
};

export const getStripeServer = () => {
  if (!stripeSecretKey) {
    return null;
  }

  if (!stripeServer) {
    // The SDK waits 80 s by default, longer than a route's 60 s; Stripe retries with
    // the same idempotency key, so a retry never charges twice. The API version is
    // pinned, so a package update cannot move it unnoticed (audit 2026-08-16): a new
    // `stripe` major refuses this literal at type-check until it is moved on purpose.
    stripeServer = new Stripe(stripeSecretKey, {
      apiVersion: "2026-11-18.endive",
      maxNetworkRetries: 2,
      timeout: 15_000,
    });
  }

  return stripeServer;
};

/** A PaymentIntent this old in a create response is Stripe's idempotent replay. */
const REPLAYED_PAYMENT_INTENT_AGE_SECONDS = 30;
const MAX_CANCELED_REPLAYS = 3;

type PaymentIntentsApi = {
  create: (
    params: Stripe.PaymentIntentCreateParams,
    options?: Stripe.RequestOptions,
  ) => Promise<Stripe.PaymentIntent>;
  retrieve: (id: string) => Promise<Stripe.PaymentIntent>;
};

/**
 * Creates the checkout's PaymentIntent. Stripe answers a reused idempotency key with
 * the intent it created first, for 24 hours, even after the checkout canceled it
 * (tariff A → B → A with the same details): such a replay is checked and, when
 * canceled, replaced by a new intent under a key derived from the canceled one.
 */
export const createUsablePaymentIntent = async (
  paymentIntents: PaymentIntentsApi,
  params: Stripe.PaymentIntentCreateParams,
  options: Stripe.RequestOptions,
  nowSeconds = () => Date.now() / 1000,
): Promise<Stripe.PaymentIntent> => {
  let paymentIntent = await paymentIntents.create(params, options);

  for (let replay = 0; replay < MAX_CANCELED_REPLAYS; replay += 1) {
    if (nowSeconds() - paymentIntent.created < REPLAYED_PAYMENT_INTENT_AGE_SECONDS) {
      return paymentIntent;
    }

    const current = await paymentIntents.retrieve(paymentIntent.id);

    if (current.status !== "canceled") {
      return paymentIntent;
    }

    paymentIntent = await paymentIntents.create(params, {
      ...options,
      idempotencyKey: `${options.idempotencyKey}:after:${current.id}`,
    });
  }

  return paymentIntent;
};
