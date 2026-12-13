import { and, eq, inArray, or, sql } from "drizzle-orm";

import { ERASED_PERSON_NAME, type PersonKey } from "@/lib/admin/person-key";

import { getDatabase } from "./client";
import { PRUNED_MARKER } from "./data-retention";
import {
  collectPersonRecords,
  findErasureObstacles,
  isKnownPerson,
  listSameTelegramPurchases,
} from "./person-data";
import {
  accessEntitlements,
  customers,
  emailCampaignLeads,
  hubDiscountVerifications,
  purchases,
  purchaseSideEffects,
  signupAnswers,
  stripeEvents,
  telegramAccessTokens,
  telegramRenewalVerifications,
  telegramUserBindings,
} from "./schema";

/*
 * Erases one person at their request (owner decisions 2026-12-11). Kept on purpose:
 * the invoice with its buyer (the law keeps it for years), the purchase's date, sum,
 * product and country for the reports, the consent evidence (no name in it), and the
 * bare address of somebody who unsubscribed, so the site never writes there again.
 */

export type EraseResult = "blocked" | "erased" | "not_found";

/**
 * `keepMailingList`: the nightly client cleanup (24 months without a purchase or an
 * own action) erases the client, not their waitlist or mailing rows, which keep
 * their own consent and their own retention rule.
 */
export const erasePerson = (
  key: PersonKey,
  now = new Date(),
  { keepMailingList = false }: { keepMailingList?: boolean } = {},
): Promise<EraseResult> =>
  getDatabase().transaction(async (tx) => {
    const records = await collectPersonRecords(tx, key);
    if (!isKnownPerson(records)) return "not_found";

    const obstacles = await findErasureObstacles(tx, records, now);
    if (
      obstacles.recentPaymentUntil ||
      obstacles.accesses.some((access) => access.blocks)
    ) {
      return "blocked";
    }

    const { answerIds, customerIds, emails, leadIds, purchaseIds } = records;

    // A Telegram account another buyer's purchase stands on is not this person's alone.
    const shared = new Set(
      (await listSameTelegramPurchases(tx, records)).flatMap(
        (row) => row.telegramUserIds,
      ),
    );
    const ownTelegramIds = records.telegramUserIds.filter((id) => !shared.has(id));

    if (purchaseIds.length) {
      const rows = await tx
        .select({
          checkoutSessionId: purchases.checkoutSessionId,
          paymentIntentId: purchases.paymentIntentId,
        })
        .from(purchases)
        .where(inArray(purchases.id, purchaseIds));
      const sessions = rows.flatMap((row) => row.checkoutSessionId ?? []);

      for (const checks of [telegramRenewalVerifications, hubDiscountVerifications]) {
        if (sessions.length) {
          await tx.delete(checks).where(inArray(checks.checkoutSessionId, sessions));
        }
        if (ownTelegramIds.length) {
          await tx.delete(checks).where(inArray(checks.telegramUserId, ownTelegramIds));
        }
      }

      await tx
        .delete(telegramAccessTokens)
        .where(inArray(telegramAccessTokens.purchaseId, purchaseIds));
      await tx
        .delete(telegramUserBindings)
        .where(inArray(telegramUserBindings.purchaseId, purchaseIds));
      await tx
        .update(accessEntitlements)
        .set({
          currentTokenId: null,
          customerId: null,
          telegramUserId: null,
          telegramUsername: null,
          updatedAt: now,
        })
        .where(inArray(accessEntitlements.purchaseId, purchaseIds));
      await tx
        .update(stripeEvents)
        .set({
          errorMessage: null,
          payload: sql`jsonb_build_object(
            ${PRUNED_MARKER}::text, true,
            'id', ${stripeEvents.payload} -> 'id',
            'type', ${stripeEvents.payload} -> 'type',
            'data', jsonb_build_object('object', jsonb_build_object('id', ${stripeEvents.payload} -> 'data' -> 'object' -> 'id'))
          )`,
        })
        .where(
          or(
            inArray(stripeEvents.purchaseId, purchaseIds),
            inArray(
              stripeEvents.paymentIntentId,
              rows.map((row) => row.paymentIntentId),
            ),
          ),
        );
      await tx
        .update(purchases)
        .set({
          adminNote: null,
          customerAddressLineSnapshot: null,
          customerCitySnapshot: null,
          customerEmailSnapshot: null,
          customerFullNameSnapshot: ERASED_PERSON_NAME,
          customerId: null,
          customerInstagramUsernameSnapshot: null,
          customerPostalCodeSnapshot: null,
          customerTelegramUsernameSnapshot: null,
          lastPaymentErrorMessage: null,
          telegramUserId: null,
          updatedAt: now,
        })
        .where(inArray(purchases.id, purchaseIds));
    }

    // Jobs of the purchases and the mailings sent to the address: the fact that one
    // ran stays, its copy of the data goes, and one still waiting is never sent.
    const jobs = [
      ...(purchaseIds.length
        ? [inArray(purchaseSideEffects.purchaseId, purchaseIds)]
        : []),
      ...(emails.length && !keepMailingList
        ? [
            and(
              eq(purchaseSideEffects.kind, "campaign_email_delivery"),
              inArray(sql`lower(btrim(${purchaseSideEffects.recipient}))`, emails),
            ),
          ]
        : []),
    ];
    if (jobs.length) {
      await tx
        .update(purchaseSideEffects)
        .set({
          lastErrorMessage: null,
          leaseExpiresAt: null,
          leaseToken: null,
          payload: sql`CASE
            WHEN ${purchaseSideEffects.payload} ? '_outboxVersion'
              THEN jsonb_build_object('_outboxVersion', ${purchaseSideEffects.payload} -> '_outboxVersion', ${PRUNED_MARKER}::text, true)
            ELSE jsonb_build_object(${PRUNED_MARKER}::text, true)
          END`,
          recipient: null,
          status: sql`CASE WHEN ${purchaseSideEffects.status} = 'sent' THEN 'sent' ELSE 'skipped' END`,
          updatedAt: now,
        })
        .where(or(...jobs));
    }

    if (answerIds.length) {
      await tx.delete(signupAnswers).where(inArray(signupAnswers.id, answerIds));
    }
    if (leadIds.length && !keepMailingList) {
      await tx
        .delete(emailCampaignLeads)
        .where(
          sql`${inArray(emailCampaignLeads.id, leadIds)} AND ${emailCampaignLeads.emailSendStatus} <> 'blocked'`,
        );
      await tx
        .update(emailCampaignLeads)
        .set({ fullName: "", lastEmailError: "", socialContact: "", updatedAt: now })
        .where(inArray(emailCampaignLeads.id, leadIds));
    }
    if (customerIds.length) {
      await tx.delete(customers).where(inArray(customers.id, customerIds));
    }

    return "erased";
  });
