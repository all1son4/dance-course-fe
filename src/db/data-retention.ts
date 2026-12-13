import { sql } from "drizzle-orm";

import { DAY_MS } from "@/lib/time";

import { getDatabase } from "./client";

/*
 * How long personal data stays once its job is done (owner decisions 2026-12-09).
 * Nothing a purchase, an invoice or the sales book stands on is removed here.
 * Clients without a purchase (24 months after their own last action, or Anna's
 * yearly keep) are erased by `client-retention.ts`; sign-up answers by
 * `deleteExpiredSignupAnswers`.
 */

/** Waitlist and broadcast rows: a year after their email (or exclusion). */
export const CAMPAIGN_LEAD_RETENTION_MONTHS = 12;
/** Raw copies of Stripe events and delivery jobs: a year after they were handled. */
export const RAW_COPY_RETENTION_MONTHS = 12;
/** Telegram checks of a discount: a month after they stopped being usable. */
export const VERIFICATION_RETENTION_DAYS = 30;

/** The key a pruned copy carries, so the next night leaves it alone. */
export const PRUNED_MARKER = "_pruned";

const monthsBefore = (now: Date, months: number) => {
  const date = new Date(now);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date;
};

export type PersonalDataPruneResult = {
  campaignLeads: number;
  deliveryJobCopies: number;
  hubDiscountVerifications: number;
  renewalVerifications: number;
  storedInviteLinks: number;
  stripeEventCopies: number;
};

export const pruneExpiredPersonalData = async (
  now = new Date(),
): Promise<PersonalDataPruneResult> => {
  const db = getDatabase();
  const leadCutoff = monthsBefore(now, CAMPAIGN_LEAD_RETENTION_MONTHS);
  const copyCutoff = monthsBefore(now, RAW_COPY_RETENTION_MONTHS);
  const verificationCutoff = new Date(
    now.getTime() - VERIFICATION_RETENTION_DAYS * DAY_MS,
  );
  const count = (result: { count: number | null }) => result.count ?? 0;

  // One statement after another: the nightly run holds a single small connection.

  // A row still waiting for its email stays; an unsubscribed address stays forever,
  // or the site would forget it must not write there.
  const campaignLeads = await db.execute(sql`
    DELETE FROM email_campaign_leads
    WHERE email_send_status IN ('sent', 'excluded')
      AND COALESCE(email_sent_at, updated_at) < ${leadCutoff.toISOString()}::timestamptz
  `);

  // The «payment succeeded» event stays whole: «Мой доступ» and the admin build a
  // new access letter from it at any age. The rest keep their ids only.
  const stripeEventCopies = await db.execute(sql`
    UPDATE stripe_events
    SET payload = jsonb_build_object(
      ${PRUNED_MARKER}::text, true,
      'id', payload -> 'id',
      'type', payload -> 'type',
      'data', jsonb_build_object('object', jsonb_build_object('id', payload -> 'data' -> 'object' -> 'id'))
    )
    WHERE processing_status IN ('processed', 'skipped')
      AND event_type <> 'payment_intent.succeeded'
      AND COALESCE(processed_at, received_at) < ${copyCutoff.toISOString()}::timestamptz
      AND NOT payload ? ${PRUNED_MARKER}
  `);

  // The outbox version key stays: the admin counters filter on it.
  const deliveryJobCopies = await db.execute(sql`
    UPDATE purchase_side_effects
    SET payload = CASE
      WHEN payload ? '_outboxVersion'
        THEN jsonb_build_object('_outboxVersion', payload -> '_outboxVersion', ${PRUNED_MARKER}::text, true)
      ELSE jsonb_build_object(${PRUNED_MARKER}::text, true)
    END
    WHERE status IN ('sent', 'skipped')
      AND COALESCE(sent_at, updated_at) < ${copyCutoff.toISOString()}::timestamptz
      AND NOT payload ? ${PRUNED_MARKER}
  `);

  const hubDiscountVerifications = await db.execute(sql`
    DELETE FROM hub_discount_verifications WHERE expires_at < ${verificationCutoff.toISOString()}::timestamptz
  `);

  // A verified renewal check stays: «Мой доступ» reads it as a past cohort's chat.
  const renewalVerifications = await db.execute(sql`
    DELETE FROM telegram_renewal_verifications
    WHERE status <> 'verified' AND expires_at < ${verificationCutoff.toISOString()}::timestamptz
  `);

  // A used invite is no longer written to a binding (M13); older copies go.
  const storedInviteLinks = await db.execute(sql`
    UPDATE telegram_user_bindings SET invite_link = NULL WHERE invite_link IS NOT NULL
  `);

  return {
    campaignLeads: count(campaignLeads),
    deliveryJobCopies: count(deliveryJobCopies),
    hubDiscountVerifications: count(hubDiscountVerifications),
    renewalVerifications: count(renewalVerifications),
    storedInviteLinks: count(storedInviteLinks),
    stripeEventCopies: count(stripeEventCopies),
  };
};
