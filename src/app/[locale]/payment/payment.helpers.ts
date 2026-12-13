import type { ReactNode } from "react";

import {
  DEFAULT_CHECKOUT_PRODUCT,
  INSPIRATION_HUB_DISCOUNT_SLUG,
  INSPIRATION_HUB_PRODUCT_ID,
  INSPIRATION_HUB_RENEWAL_OFFER_ID,
  type SellableProduct,
} from "@/constants/sellable-products";
import { announce, quietFieldErrors } from "@/lib/announce";
import {
  PAYMENT_INPUTS,
  type PaymentAgreementFieldName,
  type PaymentCustomerFieldName,
  type PaymentInputConfig,
} from "@/lib/checkout/payment.constants";
import { prefersReducedMotion } from "@/lib/reveal";
import type { usePaymentStore } from "@/stores";

export const PAYMENT_DRAFT_SAVE_DEBOUNCE_MS = 240;
export const PAYMENT_INTENT_CREATION_DELAY_MS = 420;
/** --motion-slow, the fold of a step body, plus a frame to settle. */
export const STEP_FOLD_DURATION_MS = 340;
const LEGACY_NAVIGATION_TYPE_RELOAD = 1;
export const TELEGRAM_USERNAME_PATTERN = /^@[A-Za-z0-9_]{1,32}$/;
export const PAYMENT_API_ENDPOINTS = {
  hubDiscount: "/api/telegram/hub-discount",
  telegramRenewal: "/api/telegram/renewal",
} as const;

/**
 * What the address asks to buy. The Hub's special-price link is pasted into chat
 * posts by hand, so its slug alone is enough: without `product` and `offer` it still
 * opens the Hub at the special price instead of the default product.
 */
export const getCheckoutSelectionFromSearch = (searchParams: URLSearchParams) => {
  const isHubDiscount =
    searchParams.get("renewal")?.trim() === INSPIRATION_HUB_DISCOUNT_SLUG;

  return {
    offerId:
      searchParams.get("offer") ||
      (isHubDiscount ? INSPIRATION_HUB_RENEWAL_OFFER_ID : null),
    productId:
      searchParams.get("product") || (isHubDiscount ? INSPIRATION_HUB_PRODUCT_ID : null),
  };
};

/** The discounted Hub runs the same form against its own check (HUB-D17). */
export const getTelegramRenewalEndpoint = (slug: string) =>
  slug === INSPIRATION_HUB_DISCOUNT_SLUG
    ? PAYMENT_API_ENDPOINTS.hubDiscount
    : PAYMENT_API_ENDPOINTS.telegramRenewal;
const RENEWAL_PROFILE_FIELDS = [
  "fullName",
  "email",
  "address",
  "city",
  "postalCode",
  "country",
] as const satisfies readonly PaymentCustomerFieldName[];
export const STRIPE_INTENT_ERROR_TRANSLATION_KEYS = {
  catalog_unavailable: "errors.catalogUnavailable",
  consent_evidence_failed: "errors.consentEvidenceFailed",
  hub_discount_verification_required: "errors.telegramRenewalVerificationRequired",
  invalid_customer_data: "errors.invalidCustomerData",
  // The first three give way to the pay link's own notice; never shown as a line.
  invitation_invalid: "errors.paymentIntentRequestFailed",
  invitation_paid: "errors.paymentIntentRequestFailed",
  invitation_unavailable: "errors.paymentIntentRequestFailed",
  invitation_payment_in_progress: "errors.invitationPaymentInProgress",
  missing_client_secret: "errors.missingClientSecret",
  missing_secret_key: "errors.missingSecretKey",
  // Never stored as an error: the page reloads its catalogue instead.
  offer_changed: "errors.paymentIntentRequestFailed",
  online_group_campaign_not_configured: "errors.onlineGroupCampaignNotConfigured",
  online_group_cohort_unavailable: "errors.onlineGroupCampaignNotConfigured",
  payment_intent_failed: "errors.paymentIntentFailed",
  payment_intent_request_failed: "errors.paymentIntentRequestFailed",
  rate_limited: "errors.rateLimited",
  required_consent_missing: "errors.requiredConsentMissing",
  renewal_campaign_inactive: "errors.renewalCampaignInactive",
  renewal_payment_context_mismatch: "errors.renewalPaymentContextMismatch",
  sales_closed: "errors.salesClosed",
  telegram_renewal_verification_required: "errors.telegramRenewalVerificationRequired",
} as const;

export type RenewalStatus =
  "error" | "idle" | "loading" | "not_member" | "ready" | "verified" | "verifying";
export type RenewalStatusTone = "error" | "info" | "success";
export type SelectOption = {
  label: string;
  value: string;
};
export type CheckoutInputField = PaymentInputConfig & {
  /** "next" walks the keyboard to the following field, "done" closes it on the last. */
  enterKeyHint: "done" | "next";
  errorMessage: string;
  label: string;
  placeholder: string;
  selectOptions?: SelectOption[];
  value: string;
};
export type CheckoutAgreement = {
  checked: boolean;
  disabled: boolean;
  formName: string;
  name: PaymentAgreementFieldName;
  placeholder: ReactNode;
};

export type RenewalCampaignResponse = {
  campaign?: {
    offerId: string;
    productId: string;
    slug: string;
    sourceChatTitle: string;
    targetChatTitle: string;
    title: string;
  };
  clientId?: string;
  errorCode?: string;
  nonce?: string;
  status?: string;
  telegramUser?: {
    id: string;
    name: string;
    username: string;
  } | null;
  verified?: boolean;
};
export type RenewalVerificationResponse = {
  customerProfile?: {
    address: string;
    city: string;
    country: string;
    email: string;
    fullName: string;
    postalCode: string;
  } | null;
  errorCode?: string;
  status?: "not_member" | "verified";
  telegramUser?: {
    id: string;
    name: string;
    username: string;
  };
};

export type RenewalVerificationFailure =
  | {
      kind: "error";
      errorCode: string;
    }
  | {
      kind: "status";
      messageKey: "renewal.status.notMember" | "renewal.status.usernameMismatch";
      status: "error" | "not_member";
    };

export type PaymentStoreInstance = ReturnType<typeof usePaymentStore>;

export type CheckoutBlockReason =
  | "catalog_unavailable"
  | "invitation_paid"
  | "invitation_unavailable"
  | "renewal_unavailable"
  | "sales_closed"
  | "stale_link";

/**
 * Why the checkout shows a notice instead of the form, or null when it does not.
 * The order is the notices' priority: a dead link comes before closed sales,
 * which would otherwise be about the fallback product, not the one asked for.
 */
export const getCheckoutBlockReason = ({
  invitationState = null,
  isCatalogUnavailable,
  isRenewalUnavailable,
  isSalesClosed,
  isStaleCheckoutLink,
}: {
  /** The pay link of an invitation: paid already or no longer valid say so first. */
  invitationState?: "paid" | "ready" | "unavailable" | null;
  isCatalogUnavailable: boolean;
  isRenewalUnavailable: boolean;
  isSalesClosed: boolean;
  isStaleCheckoutLink: boolean;
}): CheckoutBlockReason | null =>
  invitationState === "paid"
    ? "invitation_paid"
    : invitationState === "unavailable"
      ? "invitation_unavailable"
      : isCatalogUnavailable
        ? "catalog_unavailable"
        : isStaleCheckoutLink
          ? "stale_link"
          : isSalesClosed
            ? "sales_closed"
            : isRenewalUnavailable
              ? "renewal_unavailable"
              : null;

export const formatTelegramUsernameInput = (value: string) => {
  const normalizedUsername = value.trim().replace(/^@/, "");

  return normalizedUsername ? `@${normalizedUsername}` : "";
};

export const getVisiblePaymentInputs = ({
  isInvitationCheckout = false,
  isRenewalCheckout,
  showsLessonLanguage,
}: {
  /** The pay link of an invitation asks no handle: its access is already given. */
  isInvitationCheckout?: boolean;
  isRenewalCheckout: boolean;
  showsLessonLanguage: boolean;
}): PaymentInputConfig[] => {
  // One handle per checkout: Telegram where it is verified, Instagram otherwise.
  const hiddenContactFields = isInvitationCheckout
    ? ["instagram", "nickname"]
    : [isRenewalCheckout ? "instagram" : "nickname"];
  const productInputs = PAYMENT_INPUTS.filter(
    (inputConfig) =>
      !hiddenContactFields.includes(inputConfig.name) &&
      (showsLessonLanguage || inputConfig.name !== "lessonLanguage"),
  );

  if (!isRenewalCheckout) {
    return productInputs;
  }

  // Sort a copy so the shared field configuration remains immutable across checkouts.
  return [...productInputs].sort((left, right) => {
    if (left.name === "nickname") {
      return -1;
    }

    if (right.name === "nickname") {
      return 1;
    }

    return 0;
  });
};

export const getCheckoutEnterKeyHint = (
  index: number,
  fieldCount: number,
): CheckoutInputField["enterKeyHint"] => (index === fieldCount - 1 ? "done" : "next");

export const resolveRenewalStatusTone = (status: RenewalStatus): RenewalStatusTone => {
  if (status === "verified") {
    return "success";
  }

  return status === "error" || status === "not_member" ? "error" : "info";
};

export const isRenewalInputDisabled = ({
  fieldName,
  isRenewalCheckout,
  isRenewalVerified,
  renewalStatus,
}: {
  fieldName: PaymentCustomerFieldName;
  isRenewalCheckout: boolean;
  isRenewalVerified: boolean;
  renewalStatus: RenewalStatus;
}) => {
  if (!isRenewalCheckout) {
    return false;
  }

  return fieldName === "nickname"
    ? renewalStatus === "verified" || renewalStatus === "verifying"
    : !isRenewalVerified;
};

/**
 * The button stays pressable with an empty or mistyped handle: pressing it
 * points at the field and says what is wrong, where a greyed-out button said
 * nothing at all.
 */
export const isTelegramVerificationDisabled = ({
  clientId,
  nonce,
  status,
}: {
  clientId: string;
  nonce: string;
  status: RenewalStatus;
}) =>
  status === "loading" ||
  status === "verified" ||
  status === "verifying" ||
  !clientId ||
  !nonce;

export const canStartTelegramRenewalVerification = ({
  claimedUsername,
  clientId,
  nonce,
  slug,
  status,
}: {
  claimedUsername: string;
  clientId: number;
  nonce: string;
  slug: string;
  status: RenewalStatus;
}) =>
  Boolean(slug) &&
  Boolean(nonce) &&
  TELEGRAM_USERNAME_PATTERN.test(claimedUsername) &&
  Number.isFinite(clientId) &&
  status !== "loading" &&
  status !== "verifying";

export const resolveRenewalVerificationFailure = ({
  data,
  isSuccessful,
}: {
  data: RenewalVerificationResponse;
  isSuccessful: boolean;
}): RenewalVerificationFailure | null => {
  if (isSuccessful) {
    return null;
  }

  if (data.errorCode === "telegram_username_mismatch") {
    return {
      kind: "status",
      messageKey: "renewal.status.usernameMismatch",
      status: "error",
    };
  }

  if (
    data.status === "not_member" ||
    data.errorCode === "telegram_user_not_in_source_chat"
  ) {
    return {
      kind: "status",
      messageKey: "renewal.status.notMember",
      status: "not_member",
    };
  }

  return {
    kind: "error",
    errorCode: data.errorCode ?? "telegram_renewal_verification_failed",
  };
};

export const isReloadNavigation = () => {
  if (typeof window === "undefined" || typeof window.performance === "undefined") {
    return false;
  }

  const [navigationEntry] = window.performance.getEntriesByType(
    "navigation",
  ) as PerformanceNavigationTiming[];

  if (navigationEntry?.type) {
    return navigationEntry.type === "reload";
  }

  const legacyNavigation = (
    window.performance as Performance & {
      navigation?: {
        type?: number;
      };
    }
  ).navigation;

  return legacyNavigation?.type === LEGACY_NAVIGATION_TYPE_RELOAD;
};

export const prefillRenewalCustomerProfile = (
  paymentStore: PaymentStoreInstance,
  customerProfile: RenewalVerificationResponse["customerProfile"],
) => {
  let hasPrefilledProfile = false;

  RENEWAL_PROFILE_FIELDS.forEach((fieldName) => {
    const value = customerProfile?.[fieldName]?.trim() ?? "";

    if (!value || paymentStore.customerData[fieldName].trim()) {
      return;
    }

    paymentStore.setCustomerField(fieldName, value);
    paymentStore.normalizeCustomerField(fieldName);
    hasPrefilledProfile = true;
  });

  return hasPrefilledProfile;
};

/**
 * What started a move through the checkout. Typing on (Enter, the keyboard's
 * "Next") means the keyboard is already open, so focus may follow; a tap on a
 * button must not pop the phone keyboard up by itself.
 */
export type CheckoutIntent = "keyboard" | "pointer" | "auto";

/** A phone or tablet: focusing a text field there opens the keyboard and shifts the page. */
const isTouchPrimary = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(pointer: coarse)").matches === true;

/** Focus may land in a field: the buyer is typing, or the device has no on-screen keyboard. */
export const shouldMoveCheckoutFocus = (intent: CheckoutIntent) =>
  intent === "keyboard" || !isTouchPrimary();

/**
 * A step that opens puts the cursor in its first field only when the buyer is
 * going by keyboard (Enter, Tab). After a click or a tap the step itself takes
 * the focus, without a ring (owner, 2026-12-07: nothing gets focus by itself).
 */
export const shouldFocusOpenedStepField = (intent: CheckoutIntent) =>
  intent === "keyboard";

/**
 * Scrolls only when the element is not already comfortably in view: what the buyer
 * can see stays where it is, so the page does not move under their thumb.
 */
export const bringIntoViewIfNeeded = (
  element: HTMLElement,
  block: "center" | "start",
) => {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  const { bottom, top } = element.getBoundingClientRect();
  // Below the fixed header and the pinned purchase bar (the step's scroll margin).
  const topEdge = Math.max(
    Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0,
    viewportHeight * 0.18,
  );
  const isComfortable =
    block === "start"
      ? top >= topEdge - 8 && top <= viewportHeight * 0.5
      : top >= topEdge && bottom <= viewportHeight - 24;

  if (!isComfortable) {
    element.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block,
    });
  }
};

/**
 * Points the buyer at a field after a press that opened its error (and maybe
 * others): focus when it will not surprise them (a screen reader then reads the
 * field with its message), otherwise just makes sure it is in view, its message
 * on screen next to it, and has that message said aloud. Call it before the
 * errors render: the other errors the press opened stay quiet.
 */
export const pointCheckoutField = (
  fieldId: string,
  intent: CheckoutIntent,
  errorMessage = "",
) => {
  const field = document.getElementById(fieldId);

  if (!field) {
    return;
  }

  quietFieldErrors();
  if (shouldMoveCheckoutFocus(intent) && document.activeElement !== field) {
    field.focus({ preventScroll: true });
  } else {
    announce(errorMessage);
  }

  bringIntoViewIfNeeded(field, "center");
};

/** Check the requested IDs before showing the store's fallback selection. */
export const isCheckoutLinkStale = ({
  products,
  productId,
  offerId,
}: {
  products: readonly SellableProduct[];
  productId: string;
  offerId: string;
}) => {
  const product = products.find(
    (candidate) => candidate.id === (productId || DEFAULT_CHECKOUT_PRODUCT.id),
  );
  return (
    (Boolean(productId) && !product) ||
    (Boolean(offerId) && !product?.offers.some((offer) => offer.id === offerId))
  );
};
