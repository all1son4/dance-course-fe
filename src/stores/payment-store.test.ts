import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import {
  DEFAULT_CHECKOUT_CURRENCY,
  DEFAULT_CHECKOUT_PRODUCT,
  SELLABLE_PRODUCTS_LIST,
  type SellableProduct,
  type SupportedCheckoutCurrency,
} from "@/constants/sellable-products";

import { installJsonFetchFixture } from "../../tests/fixtures/providers";
import {
  type CheckoutInvitation,
  type PaymentCheckoutDraft,
  PaymentStore,
  type PaymentStoreInitialization,
} from "./payment-store";

// The store targets the browser; the tests provide the timers its intent
// requests use for their timeouts and retries.
(globalThis as { window?: unknown }).window = {
  clearTimeout: (id: number) => clearTimeout(id),
  setTimeout: (handler: () => void, delayMs?: number) => setTimeout(handler, delayMs),
};

const VALID_CUSTOMER_DATA = {
  address: "ul. Testowa 1",
  city: "Warszawa",
  country: "PL",
  email: "anna@example.com",
  fullName: "Анна Строк",
  instagram: "anna.strok_dance",
  lessonLanguage: "ru",
  postalCode: "00-001",
} as const;

const cloneCatalog = (): SellableProduct[] =>
  structuredClone(SELLABLE_PRODUCTS_LIST) as SellableProduct[];

const fillValidCheckout = (store: PaymentStore) => {
  store.setSellableProducts(cloneCatalog());

  for (const [fieldName, value] of Object.entries(VALID_CUSTOMER_DATA)) {
    store.setCustomerField(fieldName as keyof typeof VALID_CUSTOMER_DATA, value);
  }

  for (const fieldName of Object.keys(store.agreements)) {
    store.setAgreement(fieldName as keyof typeof store.agreements, true);
  }
};

test("draft snapshot restores the checkout after an apply round-trip", () => {
  const source = new PaymentStore();
  fillValidCheckout(source);
  source.setSelectedCurrency("eur");

  const snapshot = source.getCheckoutDraftSnapshot();
  const restored = new PaymentStore();
  restored.applyCheckoutDraft(snapshot);

  assert.equal(restored.checkoutSessionId, source.checkoutSessionId);
  assert.equal(restored.selectedCurrency, "eur");
  assert.equal(restored.selectedProductId, source.selectedProductId);
  assert.equal(restored.selectedOfferId, source.selectedOfferId);
  assert.deepEqual(restored.customerData, source.customerData);
  assert.deepEqual(restored.agreements, source.agreements);
  assert.equal(typeof snapshot.updatedAt, "number");
});

test("material language follows the page language until the buyer picks one", () => {
  const store = new PaymentStore();
  assert.equal(store.customerData.lessonLanguage, "ru");

  store.setValidationLocale("en");
  assert.equal(store.customerData.lessonLanguage, "en");

  store.setValidationLocale("pl");
  assert.equal(store.customerData.lessonLanguage, "en");

  store.setValidationLocale("ru");
  assert.equal(store.customerData.lessonLanguage, "ru");

  store.setCustomerField("lessonLanguage", "en");
  store.setValidationLocale("pl");
  store.setValidationLocale("ru");
  assert.equal(store.customerData.lessonLanguage, "en");
});

test("a restored draft keeps a picked material language and defaults an unpicked one", () => {
  const picked = new PaymentStore();
  picked.setCustomerField("lessonLanguage", "ru");
  const pickedSnapshot = picked.getCheckoutDraftSnapshot();

  const restoredPicked = new PaymentStore();
  restoredPicked.applyCheckoutDraft({ ...pickedSnapshot, validationLocale: "pl" });
  assert.equal(restoredPicked.customerData.lessonLanguage, "ru");

  const legacySnapshot: Partial<PaymentCheckoutDraft> =
    new PaymentStore().getCheckoutDraftSnapshot();
  delete legacySnapshot.lessonLanguageChosen;
  const restoredLegacy = new PaymentStore();
  restoredLegacy.applyCheckoutDraft({ ...legacySnapshot, validationLocale: "en" });
  assert.equal(restoredLegacy.customerData.lessonLanguage, "en");
});

test("a malformed draft falls back to safe defaults", () => {
  const store = new PaymentStore();

  store.applyCheckoutDraft({
    agreements: { unexpected: "yes" } as never,
    checkoutSessionId: "   ",
    customerData: { email: 42, unexpectedField: "x" } as never,
    selectedCurrency: "usd" as never,
    selectedOfferId: "off_missing",
    selectedProductId: "prd_missing",
    validationLocale: "de" as never,
  });

  assert.equal(store.selectedProductId, DEFAULT_CHECKOUT_PRODUCT.id);
  assert.equal(store.selectedOfferId, DEFAULT_CHECKOUT_PRODUCT.defaultOfferId);
  assert.equal(store.selectedCurrency, DEFAULT_CHECKOUT_CURRENCY);
  assert.equal(store.validationLocale, "ru");
  assert.ok(store.checkoutSessionId.length > 0);
  assert.equal(store.customerData.email, "");
  assert.equal(
    Object.values(store.agreements).every((value) => value === false),
    true,
  );
});

/** The checkout as the server builds it for a page in `locale`. */
const buildCheckout = (
  locale: string,
  currency: SupportedCheckoutCurrency,
  initialization: Partial<PaymentStoreInitialization> = {},
) =>
  new PaymentStore({
    currency,
    locale,
    sellableProducts: cloneCatalog(),
    ...initialization,
  });

test("a language switch keeps what the buyer entered and the step they opened", () => {
  const onScreen = buildCheckout("ru", "pln");
  for (const [fieldName, value] of Object.entries(VALID_CUSTOMER_DATA)) {
    onScreen.setCustomerField(fieldName as keyof typeof VALID_CUSTOMER_DATA, value);
  }
  onScreen.setAgreement("privacyPolicyAcknowledgement", true);
  onScreen.setOpenedStep("billing");

  const next = buildCheckout("en", "eur");
  next.continueFrom(onScreen);

  assert.deepEqual(next.customerData, onScreen.customerData);
  assert.deepEqual(next.agreements, onScreen.agreements);
  assert.equal(next.openedStep, "billing");
  assert.equal(next.isContinuation, true);
  // The new page's own terms stay: the currency of its language, its own session.
  assert.equal(next.selectedCurrency, "eur");
  assert.notEqual(next.checkoutSessionId, onScreen.checkoutSessionId);

  // Copies, not shared objects: the page going away cannot touch the new form.
  onScreen.setCustomerField("email", "other@example.com");
  assert.equal(next.customerData.email, VALID_CUSTOMER_DATA.email);
});

test("after a language switch the errors on screen speak the new language", () => {
  const onScreen = buildCheckout("ru", "pln");
  onScreen.setCustomerField("email", "not-an-email");
  onScreen.touchCustomerField("email");
  assert.ok(onScreen.customerErrors.email);

  const next = buildCheckout("en", "eur");
  next.continueFrom(onScreen);

  const english = buildCheckout("en", "eur");
  english.setCustomerField("email", "not-an-email");
  english.touchCustomerField("email");
  assert.equal(next.touchedFields.email, true);
  assert.equal(next.customerErrors.email, english.customerErrors.email);
  assert.notEqual(next.customerErrors.email, onScreen.customerErrors.email);
});

test("after a language switch an unpicked material language follows the new page", () => {
  const next = buildCheckout("en", "eur");
  next.continueFrom(buildCheckout("ru", "pln"));
  assert.equal(next.customerData.lessonLanguage, "en");

  const picked = buildCheckout("ru", "pln");
  picked.setCustomerField("lessonLanguage", "ru");
  const nextPicked = buildCheckout("pl", "pln");
  nextPicked.continueFrom(picked);
  assert.equal(nextPicked.customerData.lessonLanguage, "ru");
});

test("a checkout of something else does not take the form over", () => {
  const onScreen = buildCheckout("ru", "pln");
  onScreen.setCustomerField("email", VALID_CUSTOMER_DATA.email);
  const other = SELLABLE_PRODUCTS_LIST.find(
    (product) => product.id !== DEFAULT_CHECKOUT_PRODUCT.id,
  );
  assert.ok(other);

  for (const initialization of [
    { offerId: other.defaultOfferId, productId: other.id },
    { renewalCampaignSlug: "renewal-link" },
  ]) {
    const next = buildCheckout("ru", "pln", initialization);
    next.continueFrom(onScreen);
    assert.equal(next.customerData.email, "");
    assert.equal(next.isContinuation, false);
  }
});

test("a renewal keeps its form and its passed Telegram check across a language switch", async (t) => {
  // The link names no product: the page learns it from the campaign.
  const renewal = SELLABLE_PRODUCTS_LIST.find(
    (product) => product.id !== DEFAULT_CHECKOUT_PRODUCT.id && product.salesEnabled,
  );
  assert.ok(renewal);
  const link = { renewalCampaignSlug: "renewal-link" };
  const onScreen = buildCheckout("ru", "pln", link);
  onScreen.configureCheckoutSelection({ productId: renewal.id });
  fillValidCheckout(onScreen);
  onScreen.setCustomerField("nickname", "@anna_test");
  onScreen.setVerificationSessionId(onScreen.checkoutSessionId);

  const next = buildCheckout("en", "eur", link);
  next.continueFrom(onScreen);

  assert.equal(next.selectedProductId, renewal.id);
  assert.equal(next.selectedOfferId, onScreen.selectedOfferId);
  assert.equal(next.customerData.email, VALID_CUSTOMER_DATA.email);
  assert.notEqual(next.checkoutSessionId, onScreen.checkoutSessionId);
  assert.equal(next.verificationSessionId, onScreen.checkoutSessionId);

  // A second switch still names the session the check was passed in.
  const last = buildCheckout("pl", "pln", link);
  last.continueFrom(next);
  assert.equal(last.verificationSessionId, onScreen.checkoutSessionId);

  // So does a reload after it.
  const reloaded = buildCheckout("pl", "pln", link);
  reloaded.applyCheckoutDraft(last.getCheckoutDraftSnapshot());
  assert.equal(reloaded.verificationSessionId, onScreen.checkoutSessionId);

  // The payment is asked for in the new session, the old one only names the check.
  const calls = installJsonFetchFixture(t, [
    { body: { clientSecret: "secret", paymentIntentId: "pi_renewal" } },
  ]);
  await last.ensureStripePaymentIntent();
  const body = JSON.parse(calls[0]?.body ?? "{}") as Record<string, unknown>;
  assert.equal(body.checkoutSessionId, last.checkoutSessionId);
  assert.equal(body.verificationSessionId, onScreen.checkoutSessionId);

  // Another renewal link needs its own check.
  const otherLink = buildCheckout("en", "eur", { renewalCampaignSlug: "other-link" });
  otherLink.continueFrom(onScreen);
  assert.equal(otherLink.verificationSessionId, "");
  assert.equal(otherLink.customerData.email, "");
});

test("an invitation's pay link keeps the person's edits across a language switch", () => {
  const invitation: CheckoutInvitation = {
    cohortTitle: null,
    email: "anna@example.com",
    fullName: "Anna",
    myAccessPath: null,
    offerId: DEFAULT_CHECKOUT_PRODUCT.defaultOfferId,
    productId: DEFAULT_CHECKOUT_PRODUCT.id,
    state: "ready",
    token: "invitation-token",
  };
  const onScreen = buildCheckout("ru", "pln", { invitation });
  onScreen.setCustomerField("fullName", "Anna Strok");
  onScreen.setCustomerField("city", "Kraków");

  const next = buildCheckout("en", "eur", { invitation });
  next.continueFrom(onScreen);

  assert.equal(next.customerData.email, "anna@example.com");
  assert.equal(next.customerData.fullName, "Anna Strok");
  assert.equal(next.customerData.city, "Kraków");
  assert.equal(next.invitation?.token, "invitation-token");

  // Another person's link is another purchase.
  const otherLink = buildCheckout("en", "eur", {
    invitation: { ...invitation, token: "other-token" },
  });
  otherLink.continueFrom(onScreen);
  assert.equal(otherLink.customerData.fullName, "Anna");
});

test("an empty catalog marks the checkout unavailable and drops intent state", () => {
  const store = new PaymentStore();
  store.stripeClientSecrets = { pln: "secret_pln" };

  store.setSellableProducts([]);

  assert.equal(store.catalogStatus, "unavailable");
  assert.equal(store.isCatalogUnavailable, true);
  assert.deepEqual(store.stripeClientSecrets, {});
});

test("a catalog without the selected product marks the checkout unavailable", () => {
  const store = new PaymentStore();
  const catalog = cloneCatalog().filter(
    (product) => product.id !== store.selectedProductId,
  );

  store.setSellableProducts(catalog);

  assert.equal(store.catalogStatus, "unavailable");
});

test("server initialization renders the requested checkout in its final state", () => {
  const catalog = cloneCatalog();
  const selected = catalog.find((product) => product.id !== DEFAULT_CHECKOUT_PRODUCT.id);
  assert.ok(selected);
  selected.salesEnabled = false;

  const store = new PaymentStore({
    currency: "eur",
    locale: "en",
    offerId: selected.defaultOfferId,
    productId: selected.id,
    renewalCampaignSlug: "renewal-link",
    sellableProducts: catalog,
  });

  assert.equal(store.validationLocale, "en");
  assert.equal(store.customerData.lessonLanguage, "en");
  assert.equal(store.selectedProductId, selected.id);
  assert.equal(store.selectedOfferId, selected.defaultOfferId);
  assert.equal(store.selectedCurrency, "eur");
  assert.equal(store.renewalCampaignSlug, "renewal-link");
  assert.equal(store.catalogStatus, "closed");
});

test("server initialization keeps an unavailable catalog distinct from closed sales", () => {
  const store = new PaymentStore({
    currency: "pln",
    locale: "ru",
    sellableProducts: null,
  });

  assert.equal(store.catalogStatus, "unavailable");
  assert.equal(store.isCatalogUnavailable, true);
  assert.equal(store.isSalesClosed, false);
});

test("a link to a product the catalogue no longer sells falls back to the default selection", () => {
  const removed = SELLABLE_PRODUCTS_LIST.find(
    (product) => product.id !== DEFAULT_CHECKOUT_PRODUCT.id,
  );
  assert.ok(removed);
  const catalog = cloneCatalog().filter((product) => product.id !== removed.id);

  const store = new PaymentStore({
    currency: "eur",
    locale: "ru",
    offerId: removed.defaultOfferId,
    productId: removed.id,
    sellableProducts: catalog,
  });

  // The requested product is gone but the catalogue is authoritative, so the
  // stale-link notice (driven by the missing id) applies - not "unavailable".
  assert.equal(store.hasAuthoritativeCatalog, true);
  assert.equal(store.isCatalogUnavailable, false);
  assert.equal(store.selectedProductId, DEFAULT_CHECKOUT_PRODUCT.id);
  assert.equal(
    store.sellableProducts.some((product) => product.id === removed.id),
    false,
  );
});

test("[BEH-REN-02] a renewal checkout whose target left the catalogue stays unavailable", () => {
  const removed = SELLABLE_PRODUCTS_LIST.find(
    (product) => product.id !== DEFAULT_CHECKOUT_PRODUCT.id,
  );
  assert.ok(removed);
  const catalog = cloneCatalog().filter((product) => product.id !== removed.id);

  const store = new PaymentStore({
    currency: "eur",
    locale: "ru",
    offerId: removed.defaultOfferId,
    productId: removed.id,
    renewalCampaignSlug: "renewal-link",
    sellableProducts: catalog,
  });

  assert.equal(store.catalogStatus, "unavailable");
});

test("a price change during catalog refresh invalidates minted intents", () => {
  const store = new PaymentStore();
  store.setSellableProducts(cloneCatalog());
  store.stripeClientSecrets = { pln: "secret_pln" };
  const revisionBefore = store.stripeIntentStateRevision;

  const repricedCatalog = cloneCatalog();
  const selected = repricedCatalog.find(
    (product) => product.id === store.selectedProductId,
  );
  assert.ok(selected);
  selected.offers.forEach((offer) => {
    offer.prices = { ...offer.prices, pln: offer.prices.pln + 1 };
  });

  store.setSellableProducts(repricedCatalog);

  assert.deepEqual(store.stripeClientSecrets, {});
  assert.ok(store.stripeIntentStateRevision > revisionBefore);
});

test("a campaign ending without a price change still invalidates minted intents", () => {
  const store = new PaymentStore();
  const campaignCatalog = cloneCatalog();
  campaignCatalog
    .find((product) => product.id === DEFAULT_CHECKOUT_PRODUCT.id)
    ?.offers.forEach((offer) => {
      offer.campaign = "black-friday-2026";
    });
  store.setSellableProducts(campaignCatalog);
  store.stripeClientSecrets = { pln: "secret_campaign" };

  store.setSellableProducts(cloneCatalog());

  assert.deepEqual(store.stripeClientSecrets, {});
});

test("the intent request carries the offer as shown; a repriced answer reloads the catalogue, not an error", async (t) => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  const calls = installJsonFetchFixture(t, [
    { status: 409, body: { errorCode: "offer_changed" } },
  ]);

  await store.ensureStripePaymentIntent("pln");

  const body = JSON.parse(calls[0]?.body ?? "{}");
  assert.equal(body.shownPrice, store.selectedPrice);
  assert.equal(body.shownCampaign, "");
  assert.equal(store.isOfferOutdated, true);
  assert.equal(store.stripeIntentError, null);
  assert.equal(store.stripeClientSecret, "");

  const repricedCatalog = cloneCatalog();
  repricedCatalog
    .find((product) => product.id === store.selectedProductId)
    ?.offers.forEach((offer) => {
      offer.prices = { ...offer.prices, pln: offer.prices.pln + 1 };
    });
  store.setSellableProducts(repricedCatalog);

  assert.equal(store.isOfferOutdated, false);
  assert.equal(store.stripeIntentError, null);
  assert.equal(store.catalogStatus, "ready");
});

test("a reloaded catalogue with the same terms ends a repriced answer as a failed preparation", async (t) => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  installJsonFetchFixture(t, [{ status: 409, body: { errorCode: "offer_changed" } }]);
  await store.ensureStripePaymentIntent("pln");

  store.setSellableProducts(cloneCatalog());

  assert.equal(store.isOfferOutdated, false);
  assert.equal(store.stripeIntentError, "payment_intent_request_failed");
});

test("selecting the already-selected product keeps intent state untouched", () => {
  const store = new PaymentStore();
  store.setSellableProducts(cloneCatalog());
  store.stripeClientSecrets = { pln: "secret_pln" };
  const revisionBefore = store.stripeIntentStateRevision;

  store.configureCheckoutSelection({
    offerId: store.selectedOfferId,
    productId: store.selectedProductId,
  });

  assert.equal(store.stripeIntentStateRevision, revisionBefore);
  assert.deepEqual(store.stripeClientSecrets, { pln: "secret_pln" });
});

test("switching products clears intent state and bumps the revision", () => {
  const store = new PaymentStore();
  store.setSellableProducts(cloneCatalog());
  store.stripeClientSecrets = { pln: "secret_pln" };
  const revisionBefore = store.stripeIntentStateRevision;
  const otherProduct = store.sellableProducts.find(
    (product) => product.id !== store.selectedProductId,
  );
  assert.ok(otherProduct);

  store.configureCheckoutSelection({ productId: otherProduct.id });

  assert.equal(store.selectedProductId, otherProduct.id);
  assert.deepEqual(store.stripeClientSecrets, {});
  assert.ok(store.stripeIntentStateRevision > revisionBefore);
});

test("switching checkout links updates the visible sales state synchronously", () => {
  const catalog = cloneCatalog();
  const closedProduct = catalog.find(
    (product) => product.id !== DEFAULT_CHECKOUT_PRODUCT.id,
  );
  assert.ok(closedProduct);
  closedProduct.salesEnabled = false;
  const store = new PaymentStore({
    currency: "pln",
    locale: "ru",
    sellableProducts: catalog,
  });

  store.configureCheckoutSelection({ productId: closedProduct.id });
  assert.equal(store.catalogStatus, "closed");

  store.configureCheckoutSelection({ productId: DEFAULT_CHECKOUT_PRODUCT.id });
  assert.equal(store.catalogStatus, "ready");
});

test("canShowStripe requires a ready catalog, consents, and valid data", () => {
  const store = new PaymentStore();
  assert.equal(store.canShowStripe, false);

  fillValidCheckout(store);
  assert.equal(store.canShowStripe, true);

  store.setAgreement("privacyPolicyAcknowledgement", false);
  assert.equal(store.canShowStripe, false);

  store.setAgreement("privacyPolicyAcknowledgement", true);
  store.setCustomerField("email", "not-an-email");
  assert.equal(store.canShowStripe, false);
});

test("field errors appear only after the field is touched", () => {
  const store = new PaymentStore();

  store.setCustomerField("email", "broken");
  assert.equal(store.customerErrors.email, undefined);

  store.touchCustomerField("email");
  assert.ok(store.customerErrors.email);

  store.setCustomerField("email", "anna@example.com");
  assert.equal(store.customerErrors.email, undefined);
});

test("validateCustomerForm reports every missing field at once", () => {
  const store = new PaymentStore();

  store.validateCustomerForm();

  assert.ok(store.customerErrors.fullName);
  assert.ok(store.customerErrors.email);
  assert.ok(store.customerErrors.instagram);
  // A regular checkout asks for Instagram; the Telegram handle is not on its form.
  assert.equal(store.customerErrors.nickname, undefined);
  assert.equal(Object.values(store.touchedFields).every(Boolean), true);
});

test("a renewal asks for the Telegram handle instead of Instagram", () => {
  const store = new PaymentStore();
  store.setRenewalCampaignSlug("rnw_test");

  store.validateCustomerForm();

  assert.ok(store.customerErrors.nickname);
  assert.equal(store.customerErrors.instagram, undefined);

  store.setCustomerField("nickname", "anna_strok");
  store.touchCustomerField("nickname");
  assert.equal(store.customerData.nickname, "@anna_strok");
  assert.equal(store.customerErrors.nickname, undefined);
});

test("switching to a renewal re-checks the handles already touched", () => {
  const store = new PaymentStore();
  store.touchCustomerField("instagram");
  assert.ok(store.customerErrors.instagram);

  store.setRenewalCampaignSlug("rnw_test");

  assert.equal(store.customerErrors.instagram, undefined);
});

test("an Instagram handle settles from a pasted link or an @, and odd characters are reported", () => {
  const store = new PaymentStore();

  store.setCustomerField(
    "instagram",
    "https://www.instagram.com/Anna.Strok_Dance/?hl=pl",
  );
  store.touchCustomerField("instagram");
  assert.equal(store.customerData.instagram, "anna.strok_dance");
  assert.equal(store.customerErrors.instagram, undefined);

  store.setCustomerField("instagram", "@anna.dance");
  store.touchCustomerField("instagram");
  assert.equal(store.customerData.instagram, "anna.dance");

  for (const invalid of [
    "анна",
    "anna..dance",
    "anna.",
    ".anna",
    "a".repeat(31),
    "anna-dance",
  ]) {
    store.setCustomerField("instagram", invalid);
    store.touchCustomerField("instagram");
    assert.ok(store.customerErrors.instagram, invalid);
  }
});

test("customer input stays as typed and settles into its normalized form on blur", () => {
  const store = new PaymentStore();

  store.setCustomerField("instagram", "Anna.Strok");
  assert.equal(store.customerData.instagram, "Anna.Strok");
  store.touchCustomerField("instagram");
  assert.equal(store.customerData.instagram, "anna.strok");

  store.setCustomerField("country", "pl");
  store.touchCustomerField("country");
  assert.equal(store.customerData.country, "PL");

  store.setCustomerField("lessonLanguage", "EN ");
  store.touchCustomerField("lessonLanguage");
  assert.equal(store.customerData.lessonLanguage, "en");

  store.setCustomerField("fullName", "  Анна   Строк");
  assert.equal(store.customerData.fullName, "  Анна   Строк");
  store.touchCustomerField("fullName");
  assert.equal(store.customerData.fullName, "Анна Строк");
});

test("validation, the draft and the intent request see the normalized data while typing", () => {
  const store = new PaymentStore();
  fillValidCheckout(store);

  // Mid-edit values: capitals, stray whitespace. The form is still valid
  // because everything downstream reads the normalized record.
  store.setCustomerField("instagram", "Anna.Strok_Dance ");
  store.setCustomerField("fullName", "  Анна   Строк ");

  assert.equal(store.isCustomerDataValid, true);
  assert.equal(store.canShowStripe, true);
  assert.equal(store.normalizedCustomerData.instagram, "anna.strok_dance");
  // Trimmed at both ends, like the server does before it builds the intent.
  assert.equal(store.normalizedCustomerData.fullName, "Анна Строк");
  assert.equal(
    store.getCheckoutDraftSnapshot().customerData.instagram,
    "anna.strok_dance",
  );

  store.touchCustomerField("instagram");
  assert.equal(store.customerErrors.instagram, undefined);
});

test("submitting normalizes every field before it is validated", () => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  store.setCustomerField("instagram", " @anna.strok_dance ");
  store.setCustomerField("city", "  Warszawa");

  store.validateCustomerForm();

  assert.equal(store.customerData.instagram, "anna.strok_dance");
  assert.equal(store.customerData.city, "Warszawa");
  assert.deepEqual(store.customerErrors, {});
});

test("editing customer data marks the minted intent stale but keeps it mounted", () => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  store.stripeClientSecrets = { pln: "secret_pln" };
  store.stripePaymentIntentIds = { pln: "pi_pln" };
  store.stripeIntentCustomerKeys = { pln: store.stripeIntentCustomerKey };
  const revisionBefore = store.stripeIntentStateRevision;

  assert.equal(store.isStripeIntentUpdating, false);

  // Whitespace that normalizes away changes nothing on the wire.
  store.setCustomerField("city", " Warszawa");
  assert.equal(store.isStripeIntentUpdating, false);
  assert.equal(store.stripeIntentStateRevision, revisionBefore);

  store.setCustomerField("city", "Gdańsk");
  assert.equal(store.isStripeIntentUpdating, true);
  assert.equal(store.isStripeIntentStale("pln"), true);
  assert.ok(store.stripeIntentStateRevision > revisionBefore);
  // The secret survives so the card details typed into Stripe stay on screen.
  assert.deepEqual(store.stripeClientSecrets, { pln: "secret_pln" });

  store.setCustomerField("city", "Warszawa");
  assert.equal(store.isStripeIntentUpdating, false);
});

test("a stale intent is fresh again once a replacement is minted with the new data", async (t) => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  store.stripeClientSecrets = { pln: "secret_old" };
  store.stripePaymentIntentIds = { pln: "pi_old" };
  store.stripeIntentCustomerKeys = { pln: "outdated" };
  const calls = installJsonFetchFixture(t, [
    { body: { clientSecret: "secret_new", paymentIntentId: "pi_new" } },
  ]);

  assert.equal(store.isStripeIntentUpdating, true);

  await store.ensureStripePaymentIntent("pln");
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(store.stripeClientSecrets.pln, "secret_new");
  assert.equal(store.stripePaymentIntentIds.pln, "pi_new");
  assert.equal(store.isStripeIntentUpdating, false);
  assert.equal(
    JSON.parse(calls[0]?.body ?? "{}").customerData.instagram,
    "anna.strok_dance",
  );
  // The replaced intent is left open on purpose: the server mints idempotently
  // per session and form data, so an edit reverted later gets it back, and a
  // cancelled one could not be paid. Leftovers are cancelled after a payment.
  assert.equal(calls.length, 1);
});

test("a fresh intent is not minted twice", async (t) => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  store.stripeClientSecrets = { pln: "secret_pln" };
  store.stripeIntentCustomerKeys = { pln: store.stripeIntentCustomerKey };
  installJsonFetchFixture(t, []);

  await store.ensureStripePaymentIntent("pln");

  assert.equal(store.stripeClientSecrets.pln, "secret_pln");
});

for (const errorCode of [
  "sales_closed",
  "catalog_unavailable",
  "online_group_campaign_not_configured",
  // A tab opened before the cohort closed: the next cohort is not on sale yet.
  "online_group_cohort_unavailable",
  "missing_secret_key",
] as const) {
  test(`withholds checkout when the server reports ${errorCode} during payment preparation`, async (t) => {
    const store = new PaymentStore();
    fillValidCheckout(store);
    const customerData = { ...store.customerData };
    installJsonFetchFixture(t, [{ status: 409, body: { errorCode } }]);
    await store.ensureStripePaymentIntent("pln");
    assert.equal(store.canShowStripe, false);
    assert.equal(
      store.catalogStatus,
      errorCode === "sales_closed" ? "closed" : "unavailable",
    );
    assert.equal(store.stripeClientSecret, "");
    assert.deepEqual(store.customerData, customerData);
  });
}

/** A gateway (502/504) answers with an HTML page, not JSON. */
const installGatewayPageThen = (
  t: TestContext,
  replies: ("gateway" | { clientSecret: string; paymentIntentId: string })[],
) => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    const reply = replies[calls];
    calls += 1;
    if (!reply) throw new Error("unexpected_fetch_call");
    return reply === "gateway"
      ? new Response("<html><body>502 Bad Gateway</body></html>", {
          headers: { "Content-Type": "text/html" },
          status: 502,
        })
      : Response.json(reply);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  return () => calls;
};

test("a gateway page instead of JSON is retried like a network failure", async (t) => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  const calls = installGatewayPageThen(t, [
    "gateway",
    { clientSecret: "secret_after_gateway", paymentIntentId: "pi_after_gateway" },
  ]);

  await store.ensureStripePaymentIntent("pln");

  assert.equal(calls(), 2);
  assert.equal(store.stripeClientSecrets.pln, "secret_after_gateway");
});

test("a gateway page on every attempt ends as a failed request, not as page text", async (t) => {
  const store = new PaymentStore();
  fillValidCheckout(store);
  const calls = installGatewayPageThen(t, ["gateway", "gateway", "gateway"]);

  await store.ensureStripePaymentIntent("pln");

  assert.equal(calls(), 3);
  assert.equal(store.stripeIntentErrors.pln, "payment_intent_request_failed");
  assert.equal(store.stripeClientSecret, "");
});

test("checkout currency initializes once and only accepts supported values", () => {
  const store = new PaymentStore();

  store.initializeCheckoutCurrency("eur");
  assert.equal(store.selectedCurrency, "eur");

  store.initializeCheckoutCurrency("pln");
  assert.equal(store.selectedCurrency, "eur");

  store.setSelectedCurrency("usd" as never);
  assert.equal(store.selectedCurrency, DEFAULT_CHECKOUT_CURRENCY);
});

const cancelCallsOf = (calls: ReturnType<typeof installJsonFetchFixture>) =>
  calls.map((call) => ({
    body: JSON.parse(call.body),
    contentType: call.headers.get("content-type"),
    method: call.method,
    url: call.url,
  }));

test("leaving the checkout cancels each live intent of its session, in order", async (t) => {
  const store = new PaymentStore();
  store.stripePaymentIntentIds = { pln: "pi_pln", eur: "pi_eur" };
  const calls = installJsonFetchFixture(t, [{ body: {} }, { body: {} }]);

  store.clearStripeIntentState(true);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(
    cancelCallsOf(calls),
    ["pi_pln", "pi_eur"].map((paymentIntentId) => ({
      body: { checkoutSessionId: store.checkoutSessionId, paymentIntentId },
      contentType: "application/json",
      method: "POST",
      url: "/api/stripe/payment-intent/cancel",
    })),
  );
});

test("an intent shared by both currencies is cancelled once", async (t) => {
  const store = new PaymentStore();
  store.stripePaymentIntentIds = { pln: "pi_same", eur: "pi_same" };
  const calls = installJsonFetchFixture(t, [{ body: {} }]);

  store.setSalesClosed();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(
    cancelCallsOf(calls).map((call) => call.body.paymentIntentId),
    ["pi_same"],
  );
});

test("[BEH-REN-01] setting a renewal slug invalidates intents minted without it", () => {
  const store = new PaymentStore();
  store.stripeClientSecrets = { pln: "secret_pln" };

  store.setRenewalCampaignSlug("  spring-renewal  ");

  assert.equal(store.renewalCampaignSlug, "spring-renewal");
  assert.deepEqual(store.stripeClientSecrets, {});
});
