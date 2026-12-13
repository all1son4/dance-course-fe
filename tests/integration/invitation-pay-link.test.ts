import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, type TestContext } from "node:test";

import postgres from "postgres";
import type Stripe from "stripe";

import { SELLABLE_PRODUCTS } from "@/constants/sellable-products";
import { getDatabase, getDatabaseClient } from "@/db/client";
import { INITIAL_AGREEMENTS } from "@/lib/checkout/payment.constants";
import { createEmptyPaymentRecord } from "@/lib/payment-record";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The pay link of an invitation (owner, 2026-12-13) against PostgreSQL: the
 * PaymentIntent route with closed sales and one open checkout per invitation, the
 * payment written as a plain sale that names its invitation (no cohort, no access),
 * the invitation turning «paid on the site», and the marks around it. Stripe is a
 * stub; the product is one no other integration file puts in the catalogue.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;
process.env.STRIPE_SECRET_KEY ||= "sk_test_invitation_pay_link_fixture";
process.env.ACCESS_LINK_SECRET = "invitation-pay-link-integration-secret-0123456789";

const applicationClient = getDatabaseClient();
const client = postgres(databaseUrl, { max: 2, prepare: false });

const PRODUCT = SELLABLE_PRODUCTS["choreo-bundle"];
const OFFER = PRODUCT.offers[0]!;
const run = randomUUID().replaceAll("-", "").slice(0, 12);
const email = (name: string) => `pay_${run}_${name}@example.test`;
let catalogProductId = "";
let catalogOfferId = "";
let cohortId = "";

before(async () => {
  // Closed for sale: a pay link must not care.
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description,
      description_keys, default_offer_external_id, is_active, sales_enabled)
    VALUES (${PRODUCT.code}, ${PRODUCT.id}, ${PRODUCT.slug}, 'choreo', ${PRODUCT.title},
      '[]'::jsonb, '[]'::jsonb, ${OFFER.id}, true, false)
    RETURNING id`;
  catalogProductId = product!.id;
  const [offer] = await client<{ id: string }[]>`
    INSERT INTO product_offers (external_offer_id, product_id, code, label,
      telegram_access_duration_days, sort_order, sales_enabled)
    VALUES (${OFFER.id}, ${product!.id}, ${OFFER.code}, ${OFFER.label}, 60, 0, false)
    RETURNING id`;
  catalogOfferId = offer!.id;
  await client`INSERT INTO offer_prices (offer_id, currency, amount_minor)
    VALUES (${offer!.id}, 'eur', 4100), (${offer!.id}, 'pln', 17700)`;
  await client`INSERT INTO telegram_chats (chat_id, title, type)
    VALUES (${`pay_${run}_chat`}, 'Pay link cohort', 'supergroup')`;
  const [cohort] = await client<{ id: string }[]>`
    INSERT INTO online_group_cohorts (title, main_chat_id, starts_at)
    VALUES (${`Pay ${run}`}, ${`pay_${run}_chat`}, now() - interval '3 days')
    RETURNING id`;
  cohortId = cohort!.id;
});

after(async () => {
  const like = `pay_${run}_%`;
  await client`DELETE FROM checkout_consent_evidence WHERE payment_intent_id LIKE ${`pi_pay_${run}%`}`;
  await client`DELETE FROM purchase_side_effects WHERE purchase_id IN (
    SELECT id FROM purchases WHERE customer_email_snapshot LIKE ${like})`;
  await client`DELETE FROM access_entitlements WHERE purchase_id IN (
    SELECT id FROM purchases WHERE customer_email_snapshot LIKE ${like})`;
  await client`DELETE FROM purchases WHERE customer_email_snapshot LIKE ${like}
    AND settles_invitation_id IS NOT NULL`;
  await client`DELETE FROM purchases WHERE customer_email_snapshot LIKE ${like}`;
  await client`DELETE FROM customers WHERE normalized_email LIKE ${like}`;
  await client`DELETE FROM online_group_cohorts WHERE id = ${cohortId}`;
  await client`DELETE FROM telegram_chats WHERE chat_id = ${`pay_${run}_chat`}`;
  await client`DELETE FROM products WHERE id = ${catalogProductId}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

/** An invitation as the admin writes it: amount 0, in the cohort, its own customer. */
const createInvitation = async (
  name: string,
  payment: "awaiting" | "gift" | "paid_offsite" = "awaiting",
) => {
  const [customer] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name)
    VALUES (${email(name)}, ${email(name)}, ${`Invited ${name}`}) RETURNING id`;
  const [invitation] = await client<{ id: string }[]>`
    INSERT INTO purchases (payment_intent_id, checkout_session_id, customer_id,
      customer_email_snapshot, customer_full_name_snapshot, product_id, offer_id,
      product_external_id, offer_external_id, amount_minor, currency, stripe_status,
      outcome, source, invitation_kind, invitation_payment, online_group_cohort_id,
      checkout_locale, succeeded_at)
    VALUES (${`adm_offer_pi_pay_${run}_${name}`}, ${`adm_offer_cs_pay_${run}_${name}`},
      ${customer!.id}, ${email(name)}, ${`Invited ${name}`}, ${catalogProductId},
      ${catalogOfferId}, ${PRODUCT.id}, ${OFFER.id}, 0, 'pln', 'succeeded', 'succeeded',
      'admin_offer_link', 'join', ${payment}, ${cohortId}, 'ru', now())
    RETURNING id`;
  return { customerId: customer!.id, purchaseId: invitation!.id };
};

const readInvitation = async (purchaseId: string) => {
  const [row] = await client<
    { invitation_payment: string | null; invitation_payment_intent_id: string | null }[]
  >`SELECT invitation_payment, invitation_payment_intent_id FROM purchases
    WHERE id = ${purchaseId}`;
  return row!;
};

type IntentStub = { id: string; status: Stripe.PaymentIntent.Status };

/** Stripe's PaymentIntents: create mints, retrieve answers from `statuses`, cancel marks. */
const stubStripe = async (t: TestContext, statuses = new Map<string, string>()) => {
  const { getStripeServer } = await import("@/lib/stripe-checkout");
  const stripe = getStripeServer();
  assert.ok(stripe);
  // Like Stripe: a repeated idempotency key replays the first response as it was.
  const replays = new Map<string, Record<string, unknown>>();
  const create = t.mock.method(
    stripe.paymentIntents,
    "create",
    async (params: never, options?: { idempotencyKey?: string }) => {
      const key = options?.idempotencyKey ?? randomUUID();
      const replayed = replays.get(key);
      if (replayed) return replayed;
      const { metadata } = params as { metadata: Record<string, string> };
      const id = `pi_pay_${run}_${randomUUID().slice(0, 8)}`;
      statuses.set(id, "requires_payment_method");
      const response = {
        client_secret: `${id}_secret`,
        created: Math.floor(Date.now() / 1000),
        id,
        metadata,
        status: "requires_payment_method",
      };
      replays.set(key, response);
      return response;
    },
  );
  const retrieve = t.mock.method(
    stripe.paymentIntents,
    "retrieve",
    async (id: string): Promise<IntentStub> => ({
      id,
      status: (statuses.get(id) ?? "requires_payment_method") as IntentStub["status"],
    }),
  );
  const cancel = t.mock.method(
    stripe.paymentIntents,
    "cancel",
    async (id: string): Promise<IntentStub> => {
      statuses.set(id, "canceled");
      return { id, status: "canceled" };
    },
  );
  return { cancel, create, retrieve, statuses };
};

const requestPayLink = async (token: string, overrides: Record<string, unknown> = {}) => {
  const { POST } = await import("@/app/api/stripe/payment-intent/route");
  return POST(
    new Request("http://localhost/api/stripe/payment-intent", {
      body: JSON.stringify({
        agreements: Object.fromEntries(
          Object.keys(INITIAL_AGREEMENTS).map((key) => [key, true]),
        ),
        checkoutLocale: "ru",
        checkoutSessionId: randomUUID(),
        currency: "pln",
        customerData: {
          address: "Main Street 1",
          city: "Warsaw",
          country: "PL",
          email: email("buyer"),
          fullName: "Invited Buyer",
          instagram: "",
          lessonLanguage: "ru",
          nickname: "",
          postalCode: "00-001",
        },
        invitationToken: token,
        offerId: OFFER.id,
        productId: PRODUCT.id,
        shownCampaign: "",
        shownPrice: 177,
        ...overrides,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    }),
  );
};

const tokenOf = async (purchaseId: string) => {
  const { createInvitationPayToken } = await import("@/lib/access-invitations/pay-link");
  const token = createInvitationPayToken(purchaseId);
  assert.ok(token);
  return token;
};

test("a pay link opens the invitation's own tariff at today's price, closed sales or not", async (t) => {
  const stripe = await stubStripe(t);
  const { purchaseId } = await createInvitation("open");

  const response = await requestPayLink(await tokenOf(purchaseId));

  assert.equal(response.status, 200);
  assert.equal(stripe.create.mock.callCount(), 1);
  const params = stripe.create.mock.calls[0]?.arguments[0] as unknown as {
    amount: number;
    metadata: Record<string, string>;
  };
  assert.equal(params.amount, 17700);
  assert.equal(params.metadata.settles_invitation_id, purchaseId);
  // No access of its own: no cohort, no chat, so no access job can give a second one.
  assert.equal(params.metadata.online_group_cohort_id, undefined);
  assert.equal(params.metadata.telegram_channel_chat_id, undefined);
  const { paymentIntentId } = (await response.json()) as { paymentIntentId: string };
  assert.equal(
    (await readInvitation(purchaseId)).invitation_payment_intent_id,
    paymentIntentId,
  );
});

test("one open checkout per invitation: a new one closes the last, a moving one refuses", async (t) => {
  const stripe = await stubStripe(t);
  const { purchaseId } = await createInvitation("tabs");
  const token = await tokenOf(purchaseId);

  const first = (await (await requestPayLink(token)).json()) as {
    paymentIntentId: string;
  };
  const second = (await (await requestPayLink(token)).json()) as {
    paymentIntentId: string;
  };

  assert.notEqual(first.paymentIntentId, second.paymentIntentId);
  assert.equal(stripe.statuses.get(first.paymentIntentId), "canceled");
  assert.equal(
    (await readInvitation(purchaseId)).invitation_payment_intent_id,
    second.paymentIntentId,
  );

  // The second tab's payment is at the bank: a third checkout is refused and closed.
  stripe.statuses.set(second.paymentIntentId, "processing");
  const third = await requestPayLink(token);
  assert.equal(third.status, 409);
  assert.deepEqual(await third.json(), { errorCode: "invitation_payment_in_progress" });
  const minted = stripe.create.mock.calls.length;
  const lastMinted = (await stripe.create.mock.calls[minted - 1]?.result) as {
    id: string;
  };
  assert.equal(stripe.statuses.get(lastMinted.id), "canceled");
  assert.equal(stripe.statuses.get(second.paymentIntentId), "processing");
  assert.equal(
    (await readInvitation(purchaseId)).invitation_payment_intent_id,
    second.paymentIntentId,
  );
});

test("a currency switched there and back never hands out the canceled first intent", async (t) => {
  const stripe = await stubStripe(t);
  const { purchaseId } = await createInvitation("switch");
  const token = await tokenOf(purchaseId);
  const checkoutSessionId = randomUUID();
  const ask = async (currency: "eur" | "pln") =>
    (
      (await (
        await requestPayLink(token, {
          checkoutSessionId,
          currency,
          shownPrice: currency === "eur" ? 41 : 177,
        })
      ).json()) as { paymentIntentId: string }
    ).paymentIntentId;

  const pln = await ask("pln");
  const eur = await ask("eur");
  assert.equal(stripe.statuses.get(pln), "canceled");

  // Seconds later, back to PLN: Stripe would replay the canceled one; a new one comes.
  const plnAgain = await ask("pln");
  assert.notEqual(plnAgain, pln);
  assert.equal(stripe.statuses.get(plnAgain), "requires_payment_method");
  assert.equal(stripe.statuses.get(eur), "canceled");
  assert.equal((await readInvitation(purchaseId)).invitation_payment_intent_id, plnAgain);
});

test("revoking asks Stripe first: a payment at the bank keeps the invitation and its links", async (t) => {
  const stripe = await stubStripe(t);
  const { purchaseId } = await createInvitation("revoke");
  await client`UPDATE purchases SET invitation_payment_intent_id = ${`pi_pay_${run}_revoke`}
    WHERE id = ${purchaseId}`;
  stripe.statuses.set(`pi_pay_${run}_revoke`, "processing");

  const { revokeAccessInvitation } = await import("@/lib/access-invitations/service");
  assert.equal(await revokeAccessInvitation(purchaseId), "payment_in_progress");
  const [row] = await client<{ outcome: string }[]>`
    SELECT outcome FROM purchases WHERE id = ${purchaseId}`;
  assert.equal(row!.outcome, "succeeded");
  assert.equal(stripe.cancel.mock.callCount(), 0);
});

test("a pay link closes with another mark and refuses a forged token", async (t) => {
  const stripe = await stubStripe(t);
  const gift = await createInvitation("gift", "gift");

  const closed = await requestPayLink(await tokenOf(gift.purchaseId));
  assert.equal(closed.status, 409);
  assert.deepEqual(await closed.json(), { errorCode: "invitation_unavailable" });

  const forged = await requestPayLink(`${gift.purchaseId}.forged`);
  assert.equal(forged.status, 403);
  assert.deepEqual(await forged.json(), { errorCode: "invitation_invalid" });
  assert.equal(stripe.create.mock.callCount(), 0);
});

const projectPayment = async ({
  invitationId,
  paymentIntentId,
}: {
  invitationId: string;
  paymentIntentId: string;
}) => {
  const { createStripePaymentProjectionCommand } =
    await import("@/lib/stripe-events/database-sync");
  const { projectPaymentStateInTransaction } = await import("@/db/payment-projection");
  const now = new Date();
  const paymentRecord = {
    ...createEmptyPaymentRecord(),
    access_workflow: "",
    amount: "17700",
    checkout_currency: "pln",
    checkout_locale: "ru",
    currency: "pln",
    customer_email: email("buyer"),
    customer_full_name: "Invited Buyer",
    first_seen_at: now.toISOString(),
    offer_id: OFFER.id,
    outcome: "succeeded",
    payment_intent_id: paymentIntentId,
    product_id: PRODUCT.id,
    status: "succeeded",
    updated_at: now.toISOString(),
  };
  const command = createStripePaymentProjectionCommand({
    event: {
      created: Math.floor(now.getTime() / 1000),
      data: { object: { id: paymentIntentId, metadata: {} } },
      id: `evt_pay_${run}_${randomUUID().slice(0, 6)}`,
      livemode: false,
      type: "payment_intent.succeeded",
    } as unknown as Stripe.Event,
    now,
    paymentIntentId,
    paymentRecord,
    settlementSnapshot: {
      settlementAmountMinor: null,
      settlementCurrency: null,
      stripeBalanceTransactionId: null,
      stripeExchangeRate: null,
      stripeFeeAmountMinor: null,
      stripeNetAmountMinor: null,
    },
    settlesInvitationId: invitationId,
  });
  return getDatabase().transaction((transaction) =>
    projectPaymentStateInTransaction({ command, transaction }),
  );
};

test("the payment is a sale of its own: no cohort, no access; the invitation is paid on the site", async () => {
  const { customerId, purchaseId } = await createInvitation("paid");
  await client`UPDATE purchases SET invitation_payment_intent_id = ${`pi_pay_${run}_paid`}
    WHERE id = ${purchaseId}`;

  const projection = await projectPayment({
    invitationId: purchaseId,
    paymentIntentId: `pi_pay_${run}_paid`,
  });

  const [sale] = await client<
    {
      online_group_cohort_id: string | null;
      settles_invitation_id: string | null;
      source: string;
    }[]
  >`SELECT source, online_group_cohort_id, settles_invitation_id FROM purchases
    WHERE id = ${projection.purchaseId}`;
  assert.deepEqual(sale, {
    online_group_cohort_id: null,
    settles_invitation_id: purchaseId,
    source: "stripe",
  });
  const [rights] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count FROM access_entitlements
    WHERE purchase_id = ${projection.purchaseId}`;
  assert.equal(rights!.count, 0);
  assert.deepEqual(await readInvitation(purchaseId), {
    invitation_payment: "paid_site",
    invitation_payment_intent_id: null,
  });

  // One participation in the cohort, and «Мой доступ» keeps the invitation alone.
  const [participants] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count FROM purchases
    WHERE online_group_cohort_id = ${cohortId} AND outcome = 'succeeded'
      AND customer_email_snapshot LIKE ${email("paid")}`;
  assert.equal(participants!.count, 1);
  const { getCohortsOverview } = await import("@/lib/online-group/cohort-admin");
  const facts = (await getCohortsOverview()).find((item) => item.id === cohortId)?.facts;
  const [invitations] = await client<{ count: number }[]>`
    SELECT count(*)::int AS count FROM purchases
    WHERE online_group_cohort_id = ${cohortId} AND outcome = 'succeeded'`;
  assert.equal(facts?.purchases, invitations!.count);
  assert.equal(facts?.invitedParticipants, invitations!.count);
  assert.equal(facts?.invitedPayments.paidSite, 1);
  const { readMyAccessSnapshot } = await import("@/db/my-access");
  const snapshot = await readMyAccessSnapshot(getDatabase(), customerId);
  assert.deepEqual(
    snapshot?.purchases.map((purchase) => purchase.id),
    [purchaseId],
  );
  const { findMyAccessCustomerIdForPaymentIntent } = await import("@/db/my-access");
  assert.equal(
    await findMyAccessCustomerIdForPaymentIntent(getDatabase(), `pi_pay_${run}_paid`),
    customerId,
  );

  // Paid on the site is final: no mark change, no revocation, no second pay link.
  const { setInvitationPayment, markInvitationRevokedInDatabase } =
    await import("@/db/access-invitations");
  const closeCheckout = async () => "closed" as const;
  assert.equal(
    await setInvitationPayment({ closeCheckout, payment: "gift", purchaseId }),
    "paid_site",
  );
  assert.equal(
    await markInvitationRevokedInDatabase({ closeCheckout, purchaseId }),
    "paid",
  );
});

test("leaving «Оплатит позже» closes the pay link; a payment at the bank holds the mark", async () => {
  const { setInvitationPayment, markInvitationRevokedInDatabase } =
    await import("@/db/access-invitations");
  const { purchaseId } = await createInvitation("mark");
  await client`UPDATE purchases SET invitation_payment_intent_id = ${`pi_pay_${run}_mark`}
    WHERE id = ${purchaseId}`;

  const busy = async () => "busy" as const;
  assert.equal(
    await setInvitationPayment({ closeCheckout: busy, payment: "gift", purchaseId }),
    "payment_in_progress",
  );
  assert.equal(
    await markInvitationRevokedInDatabase({ closeCheckout: busy, purchaseId }),
    "payment_in_progress",
  );
  assert.equal((await readInvitation(purchaseId)).invitation_payment, "awaiting");

  const closed: string[] = [];
  assert.equal(
    await setInvitationPayment({
      closeCheckout: async (id) => {
        closed.push(id);
        return "closed";
      },
      payment: "paid_offsite",
      purchaseId,
    }),
    "done",
  );
  assert.deepEqual(closed, [`pi_pay_${run}_mark`]);
  assert.deepEqual(await readInvitation(purchaseId), {
    invitation_payment: "paid_offsite",
    invitation_payment_intent_id: null,
  });
});

test("the database keeps a payment for an invitation a sale without a cohort", async () => {
  const { purchaseId } = await createInvitation("checks");
  const refused = { code: "23514" };

  // A payment for an invitation never carries a cohort…
  await assert.rejects(
    client`INSERT INTO purchases (payment_intent_id, customer_email_snapshot, amount_minor,
      currency, stripe_status, outcome, settles_invitation_id, online_group_cohort_id)
      VALUES (${`pi_pay_${run}_cohort`}, ${email("checks")}, 17700, 'pln', 'succeeded',
        'succeeded', ${purchaseId}, ${cohortId})`,
    refused,
  );
  // …and an invitation never pays for another one.
  await assert.rejects(
    client`INSERT INTO purchases (payment_intent_id, customer_email_snapshot,
      amount_minor, currency, stripe_status, outcome, source, settles_invitation_id)
      VALUES (${`adm_offer_pi_pay_${run}_twice`}, ${email("checks")}, 0, 'pln',
        'succeeded', 'succeeded', 'admin_offer_link', ${purchaseId})`,
    refused,
  );
  // The open checkout of a pay link belongs to invitations only.
  await assert.rejects(
    client`INSERT INTO purchases (payment_intent_id, customer_email_snapshot, amount_minor,
      currency, stripe_status, outcome, invitation_payment_intent_id)
      VALUES (${`pi_pay_${run}_open`}, ${email("checks")}, 17700, 'pln', 'succeeded',
        'succeeded', 'pi_somewhere')`,
    refused,
  );
});
