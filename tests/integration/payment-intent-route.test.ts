import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, type TestContext } from "node:test";

import postgres from "postgres";

import { SELLABLE_PRODUCTS } from "@/constants/sellable-products";
import { getDatabaseClient } from "@/db/client";
import { INITIAL_AGREEMENTS } from "@/lib/checkout/payment.constants";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

// The checkout's PaymentIntent route against a catalogue row in the database: the
// amount always comes from the database, and a closed sale never reaches Stripe.

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;
process.env.STRIPE_SECRET_KEY ||= "sk_test_payment_intent_route_fixture";

const applicationClient = getDatabaseClient();
const client = postgres(databaseUrl, { max: 2, prepare: false });

// No other integration file puts this product in the catalogue.
const PRODUCT = SELLABLE_PRODUCTS["choreo-still-alive"];
const OFFER = PRODUCT.offers[0]!;
let catalogProductId: string | null = null;

before(async () => {
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description,
      description_keys, default_offer_external_id, is_active, sales_enabled)
    VALUES (${PRODUCT.code}, ${PRODUCT.id}, ${PRODUCT.slug}, 'choreo', ${PRODUCT.title},
      '[]'::jsonb, '[]'::jsonb, ${OFFER.id}, true, true)
    RETURNING id
  `;
  assert.ok(product);
  catalogProductId = product.id;
  const [offer] = await client<{ id: string }[]>`
    INSERT INTO product_offers (external_offer_id, product_id, code, label,
      telegram_access_duration_days, sort_order)
    VALUES (${OFFER.id}, ${product.id}, ${OFFER.code}, ${OFFER.label}, 60, 0)
    RETURNING id
  `;
  assert.ok(offer);
  // Deliberately not the static catalogue price: the database decides.
  await client`INSERT INTO offer_prices (offer_id, currency, amount_minor)
    VALUES (${offer.id}, 'eur', 1234), (${offer.id}, 'pln', 5678)`;
});

after(async () => {
  if (catalogProductId) {
    await client`DELETE FROM products WHERE id = ${catalogProductId}`;
  }
  await Promise.all([client.end(), applicationClient.end()]);
});

const mockStripeCreate = async (t: TestContext) => {
  const { getStripeServer } = await import("@/lib/stripe-checkout");
  const stripe = getStripeServer();
  assert.ok(stripe);
  return t.mock.method(stripe.paymentIntents, "create", async (params: never) => {
    const { metadata } = params as { metadata: Record<string, string> };
    return {
      client_secret: "pi_secret_route_fixture",
      created: Math.floor(Date.now() / 1000),
      id: `pi_route_${randomUUID()}`,
      metadata,
    };
  });
};

const setSalesEnabled = (enabled: boolean) =>
  client`UPDATE products SET sales_enabled = ${enabled} WHERE id = ${catalogProductId}`;

const requestPaymentIntent = async (body: Record<string, unknown> = {}) => {
  const { POST } = await import("@/app/api/stripe/payment-intent/route");
  return POST(
    new Request("http://localhost/api/stripe/payment-intent", {
      body: JSON.stringify({
        agreements: Object.fromEntries(
          Object.keys(INITIAL_AGREEMENTS).map((key) => [key, true]),
        ),
        checkoutLocale: "en",
        checkoutSessionId: randomUUID(),
        currency: "eur",
        customerData: {
          address: "Main Street 1",
          city: "Warsaw",
          country: "PL",
          email: "payment-intent-route@example.test",
          fullName: "Test Buyer",
          instagram: "test.buyer",
          lessonLanguage: "en",
          nickname: "",
          postalCode: "00-001",
        },
        offerId: OFFER.id,
        productId: PRODUCT.id,
        ...body,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    }),
  );
};

test("the amount sent to Stripe is the database price", async (t) => {
  await setSalesEnabled(true);
  const create = await mockStripeCreate(t);

  const response = await requestPaymentIntent();

  assert.equal(response.status, 200);
  assert.equal(create.mock.callCount(), 1);
  const params = create.mock.calls[0]?.arguments[0] as {
    amount: number;
    currency: string;
  };
  assert.equal(params.amount, 1234);
  assert.equal(params.currency, "eur");
});

test("a closed sale is refused before Stripe is asked", async (t) => {
  await setSalesEnabled(false);
  const create = await mockStripeCreate(t);

  const response = await requestPaymentIntent();

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { errorCode: "sales_closed" });
  assert.equal(create.mock.callCount(), 0);
});

test("a body field of the wrong type is a bad request, not a server error", async (t) => {
  await setSalesEnabled(true);
  const create = await mockStripeCreate(t);

  const response = await requestPaymentIntent({ offerId: 5 });

  assert.equal(response.status, 400);
  assert.equal(create.mock.callCount(), 0);
});
