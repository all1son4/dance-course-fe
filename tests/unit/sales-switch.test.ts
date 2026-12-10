import assert from "node:assert/strict";
import test from "node:test";

import { SELLABLE_PRODUCTS_LIST } from "@/constants/sellable-products";
import {
  INITIAL_AGREEMENTS,
  INITIAL_CUSTOMER_DATA,
} from "@/lib/checkout/payment.constants";
import {
  createEmptyPaymentRecord,
  type PaymentRecordSnapshot,
} from "@/lib/payment-record";
import { buildPurchaseAlertText } from "@/lib/stripe-events/purchase-alert";
import { PaymentStore } from "@/stores/payment-store";

const createReadyStore = () => {
  const store = new PaymentStore();

  store.customerData = {
    ...INITIAL_CUSTOMER_DATA,
    address: "Main Street 1",
    city: "Warsaw",
    country: "PL",
    email: "buyer@example.com",
    fullName: "Anna Test",
    instagram: "anna.test",
    postalCode: "00-001",
  };
  store.agreements = Object.fromEntries(
    Object.keys(INITIAL_AGREEMENTS).map((key) => [key, true]),
  ) as typeof INITIAL_AGREEMENTS;

  return store;
};

const closeSalesFor = (productId: string) =>
  SELLABLE_PRODUCTS_LIST.map((product) =>
    product.id === productId ? { ...product, salesEnabled: false } : product,
  );

const createPaymentRecord = (
  overrides: Partial<PaymentRecordSnapshot>,
): PaymentRecordSnapshot => ({
  ...createEmptyPaymentRecord(),
  ...overrides,
});

test("withholds the payment step for a product whose sales are switched off", () => {
  const store = createReadyStore();

  store.setSellableProducts(SELLABLE_PRODUCTS_LIST);

  assert.equal(store.canShowStripe, true);

  store.setSellableProducts(closeSalesFor(store.selectedProductId));

  assert.equal(store.catalogStatus, "closed");
  assert.equal(store.isSalesClosed, true);
  assert.equal(store.canShowStripe, false);
  // Keep closure distinct from a failed catalogue read for recovery and analytics.
  assert.equal(store.isCatalogUnavailable, false);
});

test("retains a closed product's price and identity for historical context", () => {
  const store = createReadyStore();

  store.setSellableProducts(SELLABLE_PRODUCTS_LIST);

  const openPrice = store.selectedPrice;

  store.setSellableProducts(closeSalesFor(store.selectedProductId));

  assert.equal(store.selectedProduct.id, store.selectedProductId);
  assert.equal(store.selectedPrice, openPrice);
  assert.ok(store.selectedProduct.title.length > 0);
});

test("drops a client secret minted before sales were closed", () => {
  const store = createReadyStore();

  store.setSellableProducts(SELLABLE_PRODUCTS_LIST);
  store.stripeClientSecrets = { pln: "pi_stale_secret" };

  store.setSellableProducts(closeSalesFor(store.selectedProductId));

  assert.deepEqual(store.stripeClientSecrets, {});
  assert.equal(store.stripeClientSecret, "");
});

test("blocks a disabled tariff's direct link while keeping the other tariff available", () => {
  const store = createReadyStore();
  const catalog = structuredClone(SELLABLE_PRODUCTS_LIST);
  const product = catalog.find((item) => item.code === "choreo-her-lies")!;
  assert.ok(product.offers[1]);
  product.salesEnabled = true;
  store.setSellableProducts(catalog);
  store.configureCheckoutSelection({
    productId: product.id,
    offerId: product.offers[0].id,
  });
  assert.equal(store.canShowStripe, true);
  store.stripeClientSecrets = { pln: "pi_old_secret" };

  store.configureCheckoutSelection({
    productId: product.id,
    offerId: product.offers[1].id,
  });
  assert.equal(store.isSalesClosed, true);
  assert.equal(store.canShowStripe, false);
  assert.deepEqual(store.stripeClientSecrets, {});
  assert.equal(store.selectedPrice, 100);

  store.applyCheckoutDraft({
    ...store.getCheckoutDraftSnapshot(),
    selectedProductId: product.id,
    selectedOfferId: product.offers[1].id,
  });
  assert.equal(store.isSalesClosed, true);
  product.offers[1].salesEnabled = true;
  store.setSellableProducts(catalog);
  assert.equal(store.canShowStripe, true);

  product.offers[1].salesEnabled = false;
  store.setSellableProducts(catalog);
  assert.equal(store.isSalesClosed, true);
});

test("flags a purchase that settled after sales were closed", () => {
  const paymentRecord = createPaymentRecord({
    amount: "22000",
    checkout_currency: "pln",
    currency: "pln",
    product_id: "prd_L9aK3mT7qP2x",
    product_title: "Online Group by Anna Strok",
  });
  const alertArguments = {
    eventCreatedAtIso: "2026-08-18T17:15:00.000Z",
    eventId: "evt_test",
    eventType: "payment_intent.succeeded",
    paymentRecord,
    processedAtIso: "2026-08-18T17:15:01.000Z",
  };

  assert.equal(
    buildPurchaseAlertText(alertArguments).includes("после закрытия продаж"),
    false,
  );
  const closedSalesAlert = buildPurchaseAlertText({
    ...alertArguments,
    hasClosedSales: true,
  });
  assert.equal(closedSalesAlert.includes("Оплата прошла после закрытия продаж"), true);
  assert.match(closedSalesAlert.split("\n")[1] ?? "", /продажи были закрыты/u);
});
