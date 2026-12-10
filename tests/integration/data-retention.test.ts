import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { pruneExpiredPersonalData } from "@/db/data-retention";
import { createEmptyPaymentRecord } from "@/lib/payment-record";

import { projectPayment } from "../helpers/project-payment";
import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();

process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false });
const applicationClient = getDatabaseClient();

after(async () => {
  await Promise.all([client.end(), applicationClient.end()]);
});

// Far past every retention; "recent" rows are this test run's own time.
const OLD = "2024-06-01T10:00:00Z";

test("expired personal data goes, everything still needed stays", async () => {
  const id = randomUUID().replaceAll("-", "").slice(0, 16);
  const email = (name: string) => `${name}-${id}@example.test`;
  const lead = async (
    name: string,
    status: string,
    sentAt: string | null,
    campaign = "first_touch_sales_start",
  ) => {
    const leadId = `lead_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
    await client`
      INSERT INTO email_campaign_leads (lead_id, campaign_key, email_send_status, email,
        normalized_email, full_name, email_sent_at, created_at, updated_at)
      VALUES (${leadId}, ${campaign}, ${status}, ${email(name)}, ${email(name)}, 'Retention Test',
        ${sentAt}, ${sentAt ?? OLD}, ${sentAt ?? OLD})
    `;
    return leadId;
  };
  const stripeEvent = async (name: string, type: string, processedAt: string) => {
    const eventId = `evt_retention_${name}_${id}`;
    await client`
      INSERT INTO stripe_events (stripe_event_id, event_type, payload, processing_status,
        processed_at, received_at)
      VALUES (${eventId}, ${type},
        ${client.json({ data: { object: { id: `pi_${name}_${id}`, receipt_email: "buyer@example.test" } }, id: eventId, type })},
        'processed', ${processedAt}, ${processedAt})
    `;
    return eventId;
  };
  const chatA = `retention_source_${id}`;
  const chatB = `retention_target_${id}`;
  const paymentIntentId = `pi_retention_binding_${id}`;

  try {
    const oldSent = await lead("old-sent", "sent", OLD);
    const recentSent = await lead("recent-sent", "sent", new Date().toISOString());
    const oldWaiting = await lead("old-waiting", "pending", null);
    const unsubscribed = await lead("unsubscribed", "blocked", null, "unsubscribed");

    const oldCharge = await stripeEvent("old-charge", "charge.succeeded", OLD);
    const oldSucceeded = await stripeEvent(
      "old-succeeded",
      "payment_intent.succeeded",
      OLD,
    );
    const recentCharge = await stripeEvent(
      "recent-charge",
      "charge.succeeded",
      new Date().toISOString(),
    );

    const jobKey = `retention-job-${id}`;
    await client`
      INSERT INTO purchase_side_effects (kind, deduplication_key, payload, status, sent_at, updated_at)
      VALUES ('purchase_success_email', ${jobKey},
        ${client.json({ _outboxVersion: 1, to: "buyer@example.test" })}, 'sent', ${OLD}, ${OLD})
    `;

    const hubCheck = `cs_retention_hub_${id}`;
    await client`
      INSERT INTO hub_discount_verifications (checkout_session_id, telegram_user_id, status, expires_at, basis, verified_at)
      VALUES (${hubCheck}, '42', 'verified', ${OLD}, 'active_hub', ${OLD})
    `;
    await client`
      INSERT INTO telegram_chats (chat_id, title, type)
      VALUES (${chatA}, 'Retention source', 'supergroup'), (${chatB}, 'Retention target', 'supergroup')
    `;
    const [campaign] = await client<{ id: string }[]>`
      INSERT INTO renewal_campaigns (slug, source_chat_id, target_chat_id, product_external_id,
        offer_external_id, title)
      VALUES (${`retention-${id}`}, ${chatA}, ${chatB}, 'prd_retention', 'off_retention', 'Retention')
      RETURNING id
    `;
    await client`
      INSERT INTO telegram_renewal_verifications (campaign_id, checkout_session_id, telegram_user_id,
        source_chat_id, target_chat_id, status, expires_at)
      VALUES
        (${campaign!.id}, ${`cs_retention_miss_${id}`}, '43', ${chatA}, ${chatB}, 'not_member', ${OLD}),
        (${campaign!.id}, ${`cs_retention_ok_${id}`}, '44', ${chatA}, ${chatB}, 'verified', ${OLD})
    `;

    await projectPayment({
      ...createEmptyPaymentRecord(),
      amount: "5000",
      currency: "pln",
      first_seen_at: "2026-12-09T08:00:00.000Z",
      outcome: "succeeded",
      payment_intent_id: paymentIntentId,
      status: "succeeded",
      updated_at: "2026-12-09T08:01:00.000Z",
    });
    await client`
      INSERT INTO telegram_user_bindings (purchase_id, telegram_user_id, chat_id, status,
        bound_at, last_seen_at, invite_link)
      SELECT id, '45', ${chatB}, 'active', now(), now(), 'https://t.me/+used_invite'
      FROM purchases WHERE payment_intent_id = ${paymentIntentId}
    `;

    const result = await pruneExpiredPersonalData();
    assert.ok(result.campaignLeads >= 1 && result.stripeEventCopies >= 1);

    const leadIds = (
      await client<{ lead_id: string }[]>`
        SELECT lead_id FROM email_campaign_leads
        WHERE lead_id IN ${client([oldSent, recentSent, oldWaiting, unsubscribed])}
      `
    ).map((row) => row.lead_id);
    // A year after its email the row goes; a waiting row and an unsubscribe stay.
    assert.deepEqual(leadIds.sort(), [oldWaiting, recentSent, unsubscribed].sort());

    const events = await client<
      { stripe_event_id: string; payload: Record<string, unknown> }[]
    >`
      SELECT stripe_event_id, payload FROM stripe_events
      WHERE stripe_event_id IN ${client([oldCharge, oldSucceeded, recentCharge])}
    `;
    const payloadOf = (eventId: string) =>
      events.find((row) => row.stripe_event_id === eventId)?.payload;
    assert.deepEqual(payloadOf(oldCharge), {
      _pruned: true,
      data: { object: { id: `pi_old-charge_${id}` } },
      id: oldCharge,
      type: "charge.succeeded",
    });
    // «Payment succeeded» stays whole for new access letters at any age.
    assert.equal(
      (payloadOf(oldSucceeded)?.data as { object: { receipt_email: string } }).object
        .receipt_email,
      "buyer@example.test",
    );
    assert.equal(payloadOf(recentCharge)?._pruned, undefined);

    const [job] = await client<{ payload: Record<string, unknown> }[]>`
      SELECT payload FROM purchase_side_effects WHERE deduplication_key = ${jobKey}
    `;
    assert.deepEqual(job?.payload, { _outboxVersion: 1, _pruned: true });

    const [hubCheckCount] = await client<{ hub_checks: number }[]>`
      SELECT count(*)::int AS hub_checks FROM hub_discount_verifications
      WHERE checkout_session_id = ${hubCheck}
    `;
    assert.equal(hubCheckCount?.hub_checks, 0);
    const renewalStatuses = (
      await client<{ status: string }[]>`
        SELECT status FROM telegram_renewal_verifications WHERE campaign_id = ${campaign!.id}
      `
    ).map((row) => row.status);
    assert.deepEqual(renewalStatuses, ["verified"]);

    const [binding] = await client<{ invite_link: string | null }[]>`
      SELECT b.invite_link FROM telegram_user_bindings b
      JOIN purchases p ON p.id = b.purchase_id WHERE p.payment_intent_id = ${paymentIntentId}
    `;
    assert.equal(binding?.invite_link, null);

    // A second night finds nothing new among these rows.
    await pruneExpiredPersonalData();
    const [again] = await client<{ payload: Record<string, unknown> }[]>`
      SELECT payload FROM stripe_events WHERE stripe_event_id = ${oldCharge}
    `;
    assert.deepEqual(again?.payload, payloadOf(oldCharge));
  } finally {
    await client`DELETE FROM email_campaign_leads WHERE normalized_email LIKE ${`%-${id}@example.test`}`;
    await client`DELETE FROM stripe_events WHERE stripe_event_id LIKE ${`evt_retention_%_${id}`}`;
    await client`DELETE FROM purchase_side_effects WHERE deduplication_key = ${`retention-job-${id}`}`;
    await client`DELETE FROM purchases WHERE payment_intent_id = ${paymentIntentId}`;
    await client`DELETE FROM renewal_campaigns WHERE slug = ${`retention-${id}`}`;
    await client`DELETE FROM telegram_chats WHERE chat_id IN ${client([chatA, chatB])}`;
  }
});
