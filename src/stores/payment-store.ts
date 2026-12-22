import { makeAutoObservable, runInAction } from "mobx";
import { ValidationError } from "yup";

import {
  DEFAULT_CHECKOUT_CURRENCY,
  DEFAULT_CHECKOUT_PRODUCT,
  getDefaultProductOffer,
  getProductPrice,
  getResolvedCheckoutCurrency,
  isOfferSaleOpen,
  SELLABLE_PRODUCTS_LIST,
  type SellableProduct,
  type SellableProductOffer,
  type SupportedCheckoutCurrency,
} from "@/constants/sellable-products";
import { cancelPaymentIntents } from "@/lib/checkout/cancel-payment-intents";
import {
  getPaymentContactField,
  INITIAL_AGREEMENTS,
  INITIAL_CUSTOMER_DATA,
  normalizePaymentCustomerData,
  normalizePaymentCustomerFieldValue,
  PAYMENT_INPUTS,
  type PaymentAgreementFieldName,
  type PaymentAgreementState,
  type PaymentCustomerData,
  type PaymentCustomerFieldName,
  type PaymentLessonLanguage,
  type PaymentStep,
} from "@/lib/checkout/payment.constants";
import {
  getPaymentCustomerSchema,
  type PaymentValidationLocale,
  resolvePaymentValidationLocale,
} from "@/lib/checkout/payment.validation";
import { trackApiError } from "@/lib/mixpanel-analytics";

type PaymentCustomerErrors = Partial<Record<PaymentCustomerFieldName, string>>;
type PaymentCustomerTouched = Partial<Record<PaymentCustomerFieldName, boolean>>;
type StripeClientSecrets = Partial<Record<SupportedCheckoutCurrency, string>>;
type StripePaymentIntentIds = Partial<Record<SupportedCheckoutCurrency, string>>;
type StripeIntentCustomerKeys = Partial<Record<SupportedCheckoutCurrency, string>>;
type StripeIntentErrors = Partial<
  Record<SupportedCheckoutCurrency, StripeIntentErrorCode | null>
>;
type SellableCatalogStatus = "closed" | "loading" | "ready" | "unavailable";
/**
 * The codes the checkout can meet. Request-shape codes (invalid_origin and the like)
 * cannot come from this client and fall back to the generic message.
 */
type StripeIntentErrorCode =
  | "catalog_unavailable"
  | "consent_evidence_failed"
  | "hub_discount_verification_required"
  | "invalid_customer_data"
  | "invitation_invalid"
  | "invitation_paid"
  | "invitation_payment_in_progress"
  | "invitation_unavailable"
  | "missing_client_secret"
  | "missing_secret_key"
  | "offer_changed"
  | "online_group_campaign_not_configured"
  | "online_group_cohort_unavailable"
  | "payment_intent_failed"
  | "payment_intent_request_failed"
  | "rate_limited"
  | "required_consent_missing"
  | "renewal_campaign_inactive"
  | "renewal_payment_context_mismatch"
  | "sales_closed"
  | "telegram_renewal_verification_required";
type StripeIntentResponse = {
  clientSecret?: string;
  errorCode?: StripeIntentErrorCode;
  paymentIntentId?: string;
};

export type PaymentCheckoutDraft = {
  agreements: PaymentAgreementState;
  checkoutSessionId: string;
  customerData: PaymentCustomerData;
  /** Absent in drafts saved before the buyer's own choice was tracked. */
  lessonLanguageChosen?: boolean;
  selectedCurrency: SupportedCheckoutCurrency;
  selectedOfferId: string;
  selectedProductId: string;
  updatedAt: number;
  validationLocale: PaymentValidationLocale;
  /** Absent in drafts saved before the check could outlive its session. */
  verificationSessionId?: string;
};

/**
 * The pay link of an invitation: its own product and tariff, whatever the sales switches
 * say, with the invitation's name and email filled in.
 */
export type CheckoutInvitation = {
  cohortTitle: string | null;
  email: string;
  fullName: string;
  /** «Мой доступ» of the invitation's person, for «already paid»; null without one. */
  myAccessPath: string | null;
  offerId: string;
  productId: string;
  /** The form; or what the link says instead: paid already, no longer valid. */
  state: "paid" | "ready" | "unavailable";
  token: string;
};

export type PaymentStoreInitialization = {
  currency: SupportedCheckoutCurrency;
  invitation?: CheckoutInvitation | null;
  /** The page language: error messages and the default material language follow it. */
  locale: string;
  offerId?: string | null;
  productId?: string | null;
  renewalCampaignSlug?: string | null;
  sellableProducts: SellableProduct[] | null;
};

const createCheckoutSessionId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `checkout_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

const PAYMENT_INTENT_REQUEST_TIMEOUT_MS = 10_000;
const PAYMENT_INTENT_MAX_RETRY_ATTEMPTS = 2;
const PAYMENT_INTENT_RETRY_BASE_DELAY_MS = 300;
const PAYMENT_INTENT_MAX_RETRY_DELAY_MS = 1_500;
const PAYMENT_CUSTOMER_FIELD_NAMES = PAYMENT_INPUTS.map(({ name }) => name);
const PAYMENT_AGREEMENT_FIELD_NAMES = Object.keys(
  INITIAL_AGREEMENTS,
) as PaymentAgreementFieldName[];

const normalizePaymentCustomerDataDraft = (
  customerData: Partial<PaymentCustomerData> = {},
) =>
  PAYMENT_CUSTOMER_FIELD_NAMES.reduce<PaymentCustomerData>(
    (acc, fieldName) => {
      // Drafts come from sessionStorage, so a field may hold any JSON value; a
      // non-string falls back to the default instead of failing the whole draft.
      const draftValue = customerData[fieldName];

      acc[fieldName] = normalizePaymentCustomerFieldValue(
        fieldName,
        typeof draftValue === "string" ? draftValue : INITIAL_CUSTOMER_DATA[fieldName],
      );

      return acc;
    },
    { ...INITIAL_CUSTOMER_DATA },
  );

const normalizePaymentAgreementDraft = (
  agreements: Partial<PaymentAgreementState> = {},
) =>
  PAYMENT_AGREEMENT_FIELD_NAMES.reduce<PaymentAgreementState>(
    (acc, fieldName) => {
      acc[fieldName] = Boolean(agreements[fieldName] ?? INITIAL_AGREEMENTS[fieldName]);

      return acc;
    },
    { ...INITIAL_AGREEMENTS },
  );

/** Tutorials come in Russian or English: Russian pages offer Russian, the rest English. */
const getDefaultLessonLanguage = (
  locale: PaymentValidationLocale,
): PaymentLessonLanguage => (locale === "ru" ? "ru" : "en");

const getStripeIntentErrorCode = (error: unknown): StripeIntentErrorCode => {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "payment_intent_request_failed";
  }

  if (error instanceof TypeError) {
    return "payment_intent_request_failed";
  }

  // A gateway (502/504) answers with an HTML page: the reply never reached the app,
  // so it is a transport failure like a dropped connection, not an app error code.
  if (error instanceof SyntaxError) {
    return "payment_intent_request_failed";
  }

  if (error instanceof Error) {
    return error.message as StripeIntentErrorCode;
  }

  return "payment_intent_request_failed";
};

export class PaymentStore {
  checkoutSessionId = createCheckoutSessionId();
  catalogStatus: SellableCatalogStatus = "loading";
  customerData: PaymentCustomerData = { ...INITIAL_CUSTOMER_DATA };
  customerErrors: PaymentCustomerErrors = {};
  /** Until the buyer picks a material language, it follows the page language. */
  lessonLanguageChosen = false;
  touchedFields: PaymentCustomerTouched = {};
  agreements: PaymentAgreementState = { ...INITIAL_AGREEMENTS };
  validationLocale: PaymentValidationLocale = "ru";
  selectedCurrency: SupportedCheckoutCurrency = DEFAULT_CHECKOUT_CURRENCY;
  selectedOfferId = DEFAULT_CHECKOUT_PRODUCT.defaultOfferId;
  selectedProductId = DEFAULT_CHECKOUT_PRODUCT.id;
  checkoutCurrencyInitialized = false;
  stripeClientSecrets: StripeClientSecrets = {};
  stripePaymentIntentIds: StripePaymentIntentIds = {};
  stripeIntentErrors: StripeIntentErrors = {};
  /**
   * The customer data each minted intent carries, keyed like the secrets. An
   * intent whose key no longer matches the form is stale: it stays mounted so
   * the typed card details survive, but it must be replaced before it can be
   * confirmed.
   */
  stripeIntentCustomerKeys: StripeIntentCustomerKeys = {};
  pendingStripeCurrencies = new Set<SupportedCheckoutCurrency>();
  stripeIntentStateRevision = 0;
  sellableProducts: SellableProduct[] = SELLABLE_PRODUCTS_LIST;
  renewalCampaignSlug = "";
  /**
   * The checkout session in which Telegram confirmed the buyer, "" until it has. It
   * only names the server's own record of that check: whether the record exists and
   * still holds, the server decides.
   */
  verificationSessionId = "";
  /** Set on an invitation's pay link; its selection is fixed. */
  invitation: CheckoutInvitation | null = null;
  /**
   * The server priced the offer differently from the screen (a campaign has just
   * ended): the page reloads its catalogue, which clears this.
   */
  isOfferOutdated = false;
  /** The step the buyer opened; null until they first touch the form. */
  openedStep: PaymentStep | null = null;
  /** The form was taken over from the checkout this one replaced (see continueFrom). */
  isContinuation = false;

  constructor(initialization?: PaymentStoreInitialization) {
    // Request helpers remain outside MobX instrumentation so decomposition does
    // not introduce action boundaries around the existing async control flow.
    makeAutoObservable<
      PaymentStore,
      | "getStripePaymentIntentRequestOptions"
      | "isStripePaymentIntentRequestBlocked"
      | "shouldRetryStripePaymentIntent"
      | "storeFailedStripePaymentIntent"
      | "storeSuccessfulStripePaymentIntent"
    >(
      this,
      {
        getStripePaymentIntentRequestOptions: false,
        isStripePaymentIntentRequestBlocked: false,
        pendingStripeCurrencies: false,
        shouldRetryStripePaymentIntent: false,
        storeFailedStripePaymentIntent: false,
        storeSuccessfulStripePaymentIntent: false,
      },
      { autoBind: true },
    );

    if (initialization) {
      const { invitation } = initialization;
      this.invitation = invitation ?? null;

      if (invitation) {
        this.customerData = {
          ...this.customerData,
          email: invitation.email,
          fullName: invitation.fullName,
        };
      }

      this.setValidationLocale(initialization.locale);

      // Select against the local catalogue first; applying the authoritative
      // rows afterwards derives ready/closed/unavailable for that exact link
      // before the first server render and client hydration.
      this.configureCheckoutSelection({
        offerId: invitation?.offerId ?? initialization.offerId,
        productId: invitation?.productId ?? initialization.productId,
      });
      this.initializeCheckoutCurrency(initialization.currency);
      this.setRenewalCampaignSlug(initialization.renewalCampaignSlug);

      if (initialization.sellableProducts) {
        this.setSellableProducts(initialization.sellableProducts);
      } else {
        this.setCatalogUnavailable();
      }
    }
  }

  get areAllAgreementsAccepted() {
    return Object.values(this.agreements).every(Boolean);
  }

  /**
   * What the form values become on blur and on the wire. Validation, the
   * intent request and the draft all read this shape, so a field that is
   * still being typed behaves exactly as if it had already been normalised.
   */
  get normalizedCustomerData(): PaymentCustomerData {
    return normalizePaymentCustomerData({
      ...INITIAL_CUSTOMER_DATA,
      ...this.customerData,
    });
  }

  get stripeIntentCustomerKey() {
    return JSON.stringify(this.normalizedCustomerData);
  }

  get isCustomerDataValid() {
    return this.customerSchema.isValidSync(this.normalizedCustomerData);
  }

  /**
   * Whether one field already holds an acceptable value - the tick next to it
   * and the step progress read this, without touching the field's error state.
   */
  isCustomerFieldValid(fieldName: PaymentCustomerFieldName) {
    try {
      this.customerSchema.validateSyncAt(fieldName, this.normalizedCustomerData);
      return true;
    } catch {
      return false;
    }
  }

  get canShowStripe() {
    return (
      this.catalogStatus === "ready" &&
      this.areAllAgreementsAccepted &&
      this.isCustomerDataValid
    );
  }

  get isCatalogUnavailable() {
    return this.catalogStatus === "unavailable";
  }

  get isSalesClosed() {
    return this.catalogStatus === "closed";
  }

  /**
   * True once authoritative catalogue rows are applied - whether the selected
   * product is open or closed. Stale-link detection needs this rather than
   * "ready": a closed catalogue still answers which links are dead.
   */
  get hasAuthoritativeCatalog() {
    return this.catalogStatus === "ready" || this.catalogStatus === "closed";
  }

  /** The product a checkout falls back to: the default one, else the first in the catalogue. */
  get defaultProduct() {
    return (
      this.getSellableProductById(DEFAULT_CHECKOUT_PRODUCT.id) ??
      this.sellableProducts[0] ??
      DEFAULT_CHECKOUT_PRODUCT
    );
  }

  get selectedProduct() {
    return (
      this.getSellableProductById(this.selectedProductId) ??
      this.sellableProducts[0] ??
      DEFAULT_CHECKOUT_PRODUCT
    );
  }

  get selectedOffer() {
    return (
      this.getSellableProductOfferById(this.selectedProduct, this.selectedOfferId) ??
      getDefaultProductOffer(this.selectedProduct)
    );
  }

  get selectedPrice() {
    return getProductPrice(
      this.selectedProduct,
      this.selectedOffer.id,
      this.selectedCurrency,
    );
  }

  get stripeClientSecret() {
    return this.getStripeClientSecret(this.selectedCurrency);
  }

  get stripeIntentError() {
    return this.getStripeIntentError(this.selectedCurrency);
  }

  get stripePaymentIntentId() {
    return this.getStripePaymentIntentId(this.selectedCurrency);
  }

  /** The mounted intent no longer matches the form; a replacement is due. */
  get isStripeIntentUpdating() {
    return this.isStripeIntentStale(this.selectedCurrency);
  }

  getCheckoutDraftSnapshot(): PaymentCheckoutDraft {
    this.ensureCustomerDataShape();

    return {
      agreements: { ...this.agreements },
      checkoutSessionId: this.checkoutSessionId,
      customerData: this.normalizedCustomerData,
      lessonLanguageChosen: this.lessonLanguageChosen,
      selectedCurrency: this.selectedCurrency,
      selectedOfferId: this.selectedOfferId,
      selectedProductId: this.selectedProductId,
      updatedAt: Date.now(),
      validationLocale: this.validationLocale,
      verificationSessionId: this.verificationSessionId,
    };
  }

  setSellableProducts(products: SellableProduct[]) {
    const wasOfferOutdated = this.isOfferOutdated;
    this.isOfferOutdated = false;

    if (products.length === 0) {
      this.setCatalogUnavailable();
      return;
    }

    const previousProductId = this.selectedProduct.id;
    const previousOfferId = this.selectedOffer.id;
    const previousPrice = this.selectedPrice;
    const previousCampaign = this.selectedOffer.campaign;
    let nextProduct =
      products.find((product) => product.id === this.selectedProductId) ?? null;
    let nextOffer = nextProduct
      ? this.getSellableProductOfferById(nextProduct, this.selectedOfferId)
      : null;

    if (!nextProduct || !nextOffer) {
      // A link can point at a product the authoritative catalogue no longer
      // sells. The catalogue itself is fine, so restore the default selection
      // and let the stale-link notice explain; "unavailable" would promise
      // that retrying helps when it cannot. A renewal checkout and a pay link must
      // keep their exact target, so they still degrade to unavailable.
      const fallbackProduct =
        this.renewalCampaignSlug || this.invitation
          ? null
          : (products.find((product) => product.id === DEFAULT_CHECKOUT_PRODUCT.id) ??
            null);
      const fallbackOffer = fallbackProduct
        ? getDefaultProductOffer(fallbackProduct)
        : null;

      if (!fallbackProduct || !fallbackOffer) {
        this.setCatalogUnavailable();
        return;
      }

      nextProduct = fallbackProduct;
      nextOffer = fallbackOffer;
    }

    this.sellableProducts = products;
    this.selectedProductId = nextProduct.id;
    this.selectedOfferId = nextOffer.id;

    // A closed product stays in the catalogue so its title and price still render;
    // only the payment step is withheld.
    if (!this.isSaleOpenForCheckout(nextProduct, nextOffer)) {
      this.setSalesClosed();
      return;
    }

    this.catalogStatus = "ready";

    if (
      previousProductId !== nextProduct.id ||
      previousOfferId !== nextOffer.id ||
      previousPrice !== this.selectedPrice ||
      previousCampaign !== this.selectedOffer.campaign
    ) {
      this.clearStripeIntentState(true);
    } else if (wasOfferOutdated) {
      // The reloaded catalogue still shows the same terms: say the payment could
      // not be prepared instead of waiting for a change that is not coming.
      this.setStripeIntentError(this.selectedCurrency, "payment_intent_request_failed");
    }
  }

  setCatalogUnavailable() {
    this.catalogStatus = "unavailable";
    this.clearStripeIntentState(true);
  }

  setSalesClosed() {
    this.catalogStatus = "closed";
    // Drops any client secret minted before the switch was flipped, so a tab
    // left open across the closing cannot confirm a stale PaymentIntent.
    this.clearStripeIntentState(true);
  }

  applyCheckoutDraft(draft: Partial<PaymentCheckoutDraft>) {
    // A pay link pays for its own invitation, whatever the last checkout was.
    const nextProduct = this.invitation
      ? this.selectedProduct
      : (this.getSellableProductById(draft.selectedProductId) ?? this.selectedProduct);
    const nextOffer = this.invitation
      ? this.selectedOffer
      : (this.getSellableProductOfferById(nextProduct, draft.selectedOfferId) ??
        getDefaultProductOffer(nextProduct));
    const nextCurrency = getResolvedCheckoutCurrency(
      draft.selectedCurrency ?? this.selectedCurrency,
    );
    const nextCheckoutSessionId = (draft.checkoutSessionId ?? "").trim();
    const nextValidationLocale = resolvePaymentValidationLocale(
      draft.validationLocale ?? this.validationLocale,
    );

    this.selectedProductId = nextProduct.id;
    this.selectedOfferId = nextOffer.id;
    this.selectedCurrency = nextCurrency;
    this.checkoutCurrencyInitialized = true;
    this.checkoutSessionId = nextCheckoutSessionId || createCheckoutSessionId();
    this.verificationSessionId = (draft.verificationSessionId ?? "").trim();
    this.validationLocale = nextValidationLocale;

    this.customerData = normalizePaymentCustomerDataDraft(draft.customerData);
    this.agreements = normalizePaymentAgreementDraft(draft.agreements);
    this.lessonLanguageChosen = draft.lessonLanguageChosen === true;
    this.applyDefaultLessonLanguage();

    this.customerErrors = {};
    this.touchedFields = {};
    this.syncCatalogStatus(nextProduct, nextOffer);
    this.clearStripeIntentState(false);
  }

  /**
   * Switching the language re-mounts the checkout (the locale is a route
   * segment), and the new store is built while the old one is still on screen:
   * it takes over what the buyer has entered there, when both sell the same
   * thing. What the server set stays as built: the catalogue, the currency of
   * the new language, and a new checkout session - the old page cancels its
   * intents as it goes, and the same session would get a cancelled one back. A
   * passed Telegram check stays with the session it was made in, named here.
   */
  continueFrom(previous: PaymentStore) {
    // A renewal link names no product: its campaign does, once it is loaded.
    const isSameSelection =
      Boolean(this.renewalCampaignSlug) ||
      (previous.selectedProductId === this.selectedProductId &&
        previous.selectedOfferId === this.selectedOfferId);
    const isSamePurchase =
      isSameSelection &&
      previous.renewalCampaignSlug === this.renewalCampaignSlug &&
      previous.invitation?.token === this.invitation?.token;

    if (!isSamePurchase) {
      return;
    }

    this.configureCheckoutSelection({
      offerId: previous.selectedOfferId,
      productId: previous.selectedProductId,
    });
    this.verificationSessionId = previous.verificationSessionId;

    this.customerData = { ...previous.customerData };
    this.agreements = { ...previous.agreements };
    this.lessonLanguageChosen = previous.lessonLanguageChosen;
    this.touchedFields = { ...previous.touchedFields };
    this.openedStep = previous.openedStep;
    this.isContinuation = true;
    this.applyDefaultLessonLanguage();
    // The errors already on screen, in the new language.
    this.revalidateTouchedFields();
  }

  setVerificationSessionId(sessionId: string) {
    this.verificationSessionId = sessionId;
  }

  setOpenedStep(step: PaymentStep) {
    this.openedStep = step;
  }

  configureCheckoutSelection({
    offerId,
    productId,
  }: {
    offerId?: string | null;
    productId?: string | null;
  }) {
    const nextProduct = this.getSellableProductById(productId) ?? this.defaultProduct;
    const nextOffer =
      this.getSellableProductOfferById(nextProduct, offerId) ??
      getDefaultProductOffer(nextProduct);
    const hasSelectionChanged =
      nextProduct.id !== this.selectedProductId || nextOffer.id !== this.selectedOfferId;

    if (!hasSelectionChanged) {
      return;
    }

    this.selectedProductId = nextProduct.id;
    this.selectedOfferId = nextOffer.id;
    this.syncCatalogStatus(nextProduct, nextOffer);
    this.clearStripeIntentState(true);
  }

  initializeCheckoutCurrency(currency: SupportedCheckoutCurrency) {
    if (this.checkoutCurrencyInitialized) {
      return;
    }

    this.selectedCurrency = getResolvedCheckoutCurrency(currency);
    this.checkoutCurrencyInitialized = true;
  }

  setSelectedCurrency(currency: SupportedCheckoutCurrency) {
    const nextCurrency = getResolvedCheckoutCurrency(currency);

    this.checkoutCurrencyInitialized = true;

    if (nextCurrency === this.selectedCurrency) {
      return;
    }

    this.selectedCurrency = nextCurrency;
  }

  /**
   * Stores the value as typed. Normalisation waits for the blur (or submit),
   * so editing in the middle of a field does not throw the caret to the end.
   * Minted intents are left in place: a keystroke that changes what would be
   * sent only marks them stale and invalidates requests still in flight.
   */
  setCustomerField(fieldName: PaymentCustomerFieldName, value: string) {
    this.ensureCustomerDataShape();

    if (fieldName === "lessonLanguage") {
      this.lessonLanguageChosen = true;
    }

    if (this.customerData[fieldName] !== value) {
      const previousIntentCustomerKey = this.stripeIntentCustomerKey;

      this.customerData[fieldName] = value;

      if (this.stripeIntentCustomerKey !== previousIntentCustomerKey) {
        this.invalidateStripeIntentRequests();
      }
    }

    if (this.touchedFields[fieldName]) {
      this.validateCustomerField(fieldName);
    }
  }

  /** Blur: the field settles into its canonical form and gets validated. */
  normalizeCustomerField(fieldName: PaymentCustomerFieldName) {
    this.ensureCustomerDataShape();

    const normalizedValue = normalizePaymentCustomerFieldValue(
      fieldName,
      this.customerData[fieldName],
    );

    if (this.customerData[fieldName] !== normalizedValue) {
      this.customerData[fieldName] = normalizedValue;
    }
  }

  setValidationLocale(locale: string | null | undefined) {
    const nextLocale = resolvePaymentValidationLocale(locale);

    if (nextLocale === this.validationLocale) {
      return;
    }

    this.validationLocale = nextLocale;
    this.applyDefaultLessonLanguage();
    this.revalidateTouchedFields();
  }

  /** A known catalogue follows the chosen offer; "loading"/"unavailable" stay as they are. */
  private syncCatalogStatus(product: SellableProduct, offer: SellableProductOffer) {
    if (this.catalogStatus === "closed" || this.catalogStatus === "ready") {
      this.catalogStatus = this.isSaleOpenForCheckout(product, offer)
        ? "ready"
        : "closed";
    }
  }

  /** The switches close the catalogue, never a pay link: it pays for access already given. */
  private isSaleOpenForCheckout(product: SellableProduct, offer: SellableProductOffer) {
    return this.invitation ? true : isOfferSaleOpen(product, offer);
  }

  /** What the server said of the pay link: paid meanwhile, or no longer valid. */
  private setInvitationState(state: CheckoutInvitation["state"]) {
    if (!this.invitation || this.invitation.state === state) return;

    this.invitation = { ...this.invitation, state };
    this.clearStripeIntentState(false);
  }

  private applyDefaultLessonLanguage() {
    if (this.lessonLanguageChosen) {
      return;
    }

    const defaultLanguage = getDefaultLessonLanguage(this.validationLocale);

    if (this.customerData.lessonLanguage === defaultLanguage) {
      return;
    }

    const previousIntentCustomerKey = this.stripeIntentCustomerKey;
    this.customerData.lessonLanguage = defaultLanguage;

    if (this.stripeIntentCustomerKey !== previousIntentCustomerKey) {
      this.invalidateStripeIntentRequests();
    }
  }

  setRenewalCampaignSlug(slug: string | null | undefined) {
    const nextSlug = (slug ?? "").trim();

    if (nextSlug === this.renewalCampaignSlug) {
      return;
    }

    this.renewalCampaignSlug = nextSlug;
    this.clearStripeIntentState(true);
    this.revalidateTouchedFields();
  }

  touchCustomerField(fieldName: PaymentCustomerFieldName) {
    this.normalizeCustomerField(fieldName);
    this.touchedFields[fieldName] = true;
    this.validateCustomerField(fieldName);
  }

  setAgreement(fieldName: PaymentAgreementFieldName, checked: boolean) {
    this.agreements[fieldName] = checked;
  }

  getStripeClientSecret(currency: SupportedCheckoutCurrency) {
    const resolvedCurrency = getResolvedCheckoutCurrency(currency);

    return this.stripeClientSecrets[resolvedCurrency] ?? "";
  }

  getStripeIntentError(currency: SupportedCheckoutCurrency) {
    const resolvedCurrency = getResolvedCheckoutCurrency(currency);

    return this.stripeIntentErrors[resolvedCurrency] ?? null;
  }

  getStripePaymentIntentId(currency: SupportedCheckoutCurrency) {
    const resolvedCurrency = getResolvedCheckoutCurrency(currency);

    return this.stripePaymentIntentIds[resolvedCurrency] ?? "";
  }

  isStripeIntentStale(currency: SupportedCheckoutCurrency) {
    const resolvedCurrency = getResolvedCheckoutCurrency(currency);

    return (
      Boolean(this.stripeClientSecrets[resolvedCurrency]) &&
      this.stripeIntentCustomerKeys[resolvedCurrency] !== this.stripeIntentCustomerKey
    );
  }

  async ensureStripePaymentIntent(
    currency: SupportedCheckoutCurrency = this.selectedCurrency,
  ) {
    const resolvedCurrency = getResolvedCheckoutCurrency(currency);
    const requestRevision = this.stripeIntentStateRevision;
    // The data this request carries; the minted intent is fresh for as long
    // as the form still normalises to the same record.
    const requestCustomerKey = this.stripeIntentCustomerKey;

    if (this.isStripePaymentIntentRequestBlocked(resolvedCurrency)) {
      return;
    }

    this.pendingStripeCurrencies.add(resolvedCurrency);
    this.setStripeIntentError(resolvedCurrency, null);

    let finalHttpStatus: number | undefined;

    try {
      let data: StripeIntentResponse | null = null;
      let lastErrorCode: StripeIntentErrorCode = "payment_intent_request_failed";

      // Stripe intent creation is a network boundary in the checkout flow, so retry
      // only transport-like failures and keep API validation failures visible. The
      // awaits stay in this method so no extra microtask can precede the stale check.
      // The body is fixed before the first attempt: a retry that re-read the
      // form after an edit would mint (and then discard) the intent the
      // parallel, up-to-date request is about to store.
      const requestBody = this.getStripePaymentIntentRequestOptions(
        resolvedCurrency,
        new AbortController().signal,
      ).body;

      for (let attempt = 0; attempt <= PAYMENT_INTENT_MAX_RETRY_ATTEMPTS; attempt += 1) {
        const requestController = new AbortController();
        const timeoutId = window.setTimeout(() => {
          requestController.abort();
        }, PAYMENT_INTENT_REQUEST_TIMEOUT_MS);

        try {
          finalHttpStatus = undefined;
          const response = await fetch("/api/stripe/payment-intent", {
            ...this.getStripePaymentIntentRequestOptions(
              resolvedCurrency,
              requestController.signal,
            ),
            body: requestBody,
          });
          finalHttpStatus = response.ok ? undefined : response.status;
          const responseData = (await response.json()) as StripeIntentResponse;

          if (!response.ok) {
            const errorCode = responseData.errorCode ?? "payment_intent_request_failed";
            lastErrorCode = errorCode;

            if (this.shouldRetryStripePaymentIntent(errorCode, attempt)) {
              await this.waitForNextStripeIntentRetry(attempt);
              continue;
            }

            throw new Error(errorCode);
          }

          if (!responseData.clientSecret) {
            lastErrorCode = "missing_client_secret";
            throw new Error("missing_client_secret");
          }

          data = responseData;
          break;
        } catch (error) {
          const errorCode = getStripeIntentErrorCode(error);

          lastErrorCode = errorCode;

          if (this.shouldRetryStripePaymentIntent(errorCode, attempt)) {
            await this.waitForNextStripeIntentRetry(attempt);
            continue;
          }

          throw error;
        } finally {
          window.clearTimeout(timeoutId);
        }
      }

      if (!data?.clientSecret) {
        throw new Error(lastErrorCode);
      }

      if (this.isStripeIntentRequestStale(requestRevision)) {
        // The customer changed checkout data while this request was in flight:
        // the answer is simply dropped. Never cancelled from here - the server
        // mints idempotently per session and form data, so reverting an edit
        // gets this same intent back, and a cancelled one could not be paid.
        // Unused intents are cancelled once a payment succeeds.
        return;
      }

      this.storeSuccessfulStripePaymentIntent(resolvedCurrency, data, requestCustomerKey);
    } catch (error) {
      if (this.isStripeIntentRequestStale(requestRevision)) {
        return;
      }

      void trackApiError({
        endpoint: "/api/stripe/payment-intent",
        errorCode: getStripeIntentErrorCode(error),
        failureStage: "intent_creation",
        method: "POST",
        status: finalHttpStatus,
      });
      this.storeFailedStripePaymentIntent(resolvedCurrency, error);
    } finally {
      this.pendingStripeCurrencies.delete(resolvedCurrency);
    }
  }

  private isStripePaymentIntentRequestBlocked(currency: SupportedCheckoutCurrency) {
    return (
      !this.canShowStripe ||
      (Boolean(this.getStripeClientSecret(currency)) &&
        !this.isStripeIntentStale(currency)) ||
      this.pendingStripeCurrencies.has(currency)
    );
  }

  private getStripePaymentIntentRequestOptions(
    currency: SupportedCheckoutCurrency,
    signal: AbortSignal,
  ): RequestInit {
    return {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        agreements: this.agreements,
        checkoutLocale: this.validationLocale,
        checkoutSessionId: this.checkoutSessionId,
        customerData: this.normalizedCustomerData,
        currency,
        ...(this.invitation ? { invitationToken: this.invitation.token } : {}),
        offerId: this.selectedOffer.id,
        productId: this.selectedProduct.id,
        renewalCampaignSlug: this.renewalCampaignSlug,
        shownCampaign: this.selectedOffer.campaign ?? "",
        shownPrice: this.selectedPrice,
        ...(this.verificationSessionId
          ? { verificationSessionId: this.verificationSessionId }
          : {}),
      }),
      signal,
    };
  }

  private shouldRetryStripePaymentIntent(
    errorCode: StripeIntentErrorCode,
    attempt: number,
  ) {
    return (
      this.isRetryableStripeIntentError(errorCode) &&
      attempt < PAYMENT_INTENT_MAX_RETRY_ATTEMPTS
    );
  }

  private storeSuccessfulStripePaymentIntent(
    currency: SupportedCheckoutCurrency,
    data: StripeIntentResponse,
    customerKey: string,
  ) {
    runInAction(() => {
      // A pay link keeps one open payment: the server has just closed the one of
      // the other currency, so it must not be mounted again on a switch back.
      if (this.invitation) {
        this.stripeClientSecrets = {};
        this.stripePaymentIntentIds = {};
        this.stripeIntentCustomerKeys = {};
      }
      this.stripeClientSecrets = {
        ...this.stripeClientSecrets,
        [currency]: data.clientSecret ?? "",
      };
      this.stripePaymentIntentIds = {
        ...this.stripePaymentIntentIds,
        [currency]: data.paymentIntentId ?? "",
      };
      this.stripeIntentCustomerKeys = {
        ...this.stripeIntentCustomerKeys,
        [currency]: customerKey,
      };
      this.setStripeIntentError(currency, null);
      // The replaced intent stays open (see ensureStripePaymentIntent): an
      // edit reverted later gets it back through the server's idempotency, and
      // cancelUnusedPaymentIntents clears the leftovers after a payment.
    });
  }

  private storeFailedStripePaymentIntent(
    currency: SupportedCheckoutCurrency,
    error: unknown,
  ) {
    runInAction(() => {
      const errorCode = getStripeIntentErrorCode(error);

      // A stale intent that could not be replaced must not stay confirmable
      // with outdated data: drop it along with the failed attempt.
      this.stripeClientSecrets = {
        ...this.stripeClientSecrets,
        [currency]: "",
      };
      this.stripePaymentIntentIds = {
        ...this.stripePaymentIntentIds,
        [currency]: "",
      };
      this.stripeIntentCustomerKeys = {
        ...this.stripeIntentCustomerKeys,
        [currency]: "",
      };

      // Not an error for the buyer: the page shows the current price instead.
      if (errorCode === "offer_changed") {
        this.isOfferOutdated = true;
        return;
      }

      this.setStripeIntentError(currency, errorCode);

      // A tab opened before the switch was flipped still believes the catalogue
      // is ready. The server just said otherwise, so settle into the closed
      // state instead of leaving a live-looking form behind an error line.
      if (errorCode === "invitation_paid") {
        this.setInvitationState("paid");
      } else if (
        errorCode === "invitation_invalid" ||
        errorCode === "invitation_unavailable"
      ) {
        this.setInvitationState("unavailable");
      } else if (errorCode === "sales_closed") {
        this.setSalesClosed();
      } else if (
        errorCode === "catalog_unavailable" ||
        errorCode === "online_group_campaign_not_configured" ||
        errorCode === "online_group_cohort_unavailable" ||
        errorCode === "missing_secret_key"
      ) {
        this.setCatalogUnavailable();
      }
    });
  }

  private isRetryableStripeIntentError(errorCode: StripeIntentErrorCode) {
    return (
      errorCode === "consent_evidence_failed" ||
      errorCode === "payment_intent_request_failed"
    );
  }

  private async waitForNextStripeIntentRetry(attempt: number) {
    const delay = Math.min(
      PAYMENT_INTENT_RETRY_BASE_DELAY_MS * 2 ** attempt,
      PAYMENT_INTENT_MAX_RETRY_DELAY_MS,
    );

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, delay);
    });
  }

  validateCustomerField(fieldName: PaymentCustomerFieldName) {
    this.ensureCustomerDataShape();

    try {
      this.customerSchema.validateSyncAt(fieldName, this.normalizedCustomerData);
      this.clearFieldError(fieldName);
    } catch (error) {
      if (error instanceof ValidationError) {
        this.customerErrors[fieldName] = error.message;
        return;
      }

      throw error;
    }
  }

  validateCustomerForm() {
    this.ensureCustomerDataShape();
    PAYMENT_CUSTOMER_FIELD_NAMES.forEach((fieldName) => {
      this.normalizeCustomerField(fieldName);
    });
    this.markAllFieldsTouched();

    try {
      this.customerSchema.validateSync(this.customerData, {
        abortEarly: false,
      });
      this.customerErrors = {};
    } catch (error) {
      if (error instanceof ValidationError) {
        const nextErrors: PaymentCustomerErrors = {};
        const validationErrors = error.inner.length > 0 ? error.inner : [error];

        validationErrors.forEach((validationError) => {
          const path = validationError.path as PaymentCustomerFieldName | undefined;

          if (path && !nextErrors[path]) {
            nextErrors[path] = validationError.message;
          }
        });

        this.customerErrors = nextErrors;
        return;
      }

      throw error;
    }
  }

  private getSellableProductById(productId: string | null | undefined) {
    return this.sellableProducts.find((product) => product.id === productId);
  }

  private getSellableProductOfferById(
    product: SellableProduct,
    offerId: string | null | undefined,
  ) {
    return product.offers.find((offer) => offer.id === offerId);
  }

  /**
   * Asks for the intent again after a failure. The error is cleared first so
   * the request is not blocked, and the currency keeps whatever it had.
   */
  retryStripePaymentIntent() {
    const currency = getResolvedCheckoutCurrency(this.selectedCurrency);
    this.setStripeIntentError(currency, null);

    return this.ensureStripePaymentIntent(currency);
  }

  clearStripeIntentState(
    cancelActiveIntents = false,
    checkoutSessionId = this.checkoutSessionId,
  ) {
    this.stripeIntentStateRevision += 1;

    // Resetting the revision invalidates any in-flight creation request. When the
    // reset is caused by a real checkout change, cancel the already-created intents.
    const activePaymentIntentIds = cancelActiveIntents
      ? Object.values(this.stripePaymentIntentIds).filter(Boolean)
      : [];

    this.stripeClientSecrets = {};
    this.stripePaymentIntentIds = {};
    this.stripeIntentCustomerKeys = {};
    this.stripeIntentErrors = {};
    this.pendingStripeCurrencies.clear();

    if (activePaymentIntentIds.length > 0) {
      this.cancelStripePaymentIntents(activePaymentIntentIds, checkoutSessionId);
    }
  }

  /**
   * The form changed under a request: whatever it returns describes data the
   * customer no longer has on screen, so it is discarded (and cancelled) on
   * arrival, and the pending mark is lifted so the settled data can mint.
   */
  private invalidateStripeIntentRequests() {
    this.stripeIntentStateRevision += 1;
    this.pendingStripeCurrencies.clear();
  }

  private clearFieldError(fieldName: PaymentCustomerFieldName) {
    if (!this.customerErrors[fieldName]) {
      return;
    }

    const nextErrors = { ...this.customerErrors };
    delete nextErrors[fieldName];
    this.customerErrors = nextErrors;
  }

  private ensureCustomerDataShape() {
    const nextCustomerData = {
      ...INITIAL_CUSTOMER_DATA,
      ...this.customerData,
    };
    const hasMissingField = PAYMENT_INPUTS.some(
      (field) => typeof this.customerData[field.name] !== "string",
    );

    if (!hasMissingField) {
      return;
    }

    this.customerData = nextCustomerData;
  }

  private markAllFieldsTouched() {
    this.touchedFields = PAYMENT_INPUTS.reduce(
      (acc, field) => {
        acc[field.name] = true;
        return acc;
      },
      {} as Record<PaymentCustomerFieldName, boolean>,
    );
  }

  private setStripeIntentError(
    currency: SupportedCheckoutCurrency,
    errorCode: StripeIntentErrorCode | null,
  ) {
    this.stripeIntentErrors = {
      ...this.stripeIntentErrors,
      [currency]: errorCode,
    };
  }

  private get customerSchema() {
    return getPaymentCustomerSchema(
      this.validationLocale,
      getPaymentContactField(this.renewalCampaignSlug, Boolean(this.invitation)),
    );
  }

  private isStripeIntentRequestStale(requestRevision: number) {
    return requestRevision !== this.stripeIntentStateRevision;
  }

  private revalidateTouchedFields() {
    PAYMENT_INPUTS.forEach((field) => {
      if (!this.touchedFields[field.name]) {
        return;
      }

      this.validateCustomerField(field.name);
    });
  }

  private cancelStripePaymentIntents(
    paymentIntentIds: string[],
    checkoutSessionId: string,
  ) {
    if (typeof window === "undefined") {
      return;
    }

    cancelPaymentIntents([...new Set(paymentIntentIds)], checkoutSessionId);
  }
}
