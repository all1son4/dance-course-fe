import { eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { ensureClientForAnswer } from "./client-from-answer";
import type * as schema from "./schema";
import { accessEntitlements, customers, purchases, signupAnswers } from "./schema";
import type { DatabaseTransaction } from "./transaction";

/*
 * One-off for the client base (owner decisions 2026-12-12): everyone already known
 * gets a client record. Answers without a client get one by their email (or their
 * handle); invitations known only by a Telegram account get a client of that
 * account. A Telegram account that is also on an existing client's purchase is
 * only counted: tying it is the owner's call per person. Idempotent: a second run
 * finds nothing to do. Reports counts only, never names or addresses.
 */

export type ClientBaseBackfillReport = {
  answersLinkedToExisting: number;
  answersWithNewClient: number;
  answersWithoutContact: number;
  telegramClientsCreated: number;
  telegramPurchasesLinked: number;
  telegramRightsLinked: number;
  telegramOnExistingClient: number;
  unlinkedWithoutTelegram: number;
};

type Database = PostgresJsDatabase<typeof schema>;

const ROLLBACK = new Error("client_base_backfill_dry_run");

/** Runs the backfill and keeps it only with `write`; a dry run rolls everything back. */
export async function backfillClientBase(
  db: Database,
  { now = new Date(), write }: { now?: Date; write: boolean },
): Promise<ClientBaseBackfillReport> {
  let report: ClientBaseBackfillReport | null = null;
  try {
    await db.transaction(async (tx) => {
      report = await backfillClientBaseIn(tx, now);
      if (!write) throw ROLLBACK;
    });
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
  if (!report) throw new Error("client_base_backfill_no_report");
  return report;
}

/** The backfill itself, inside the caller's transaction. */
export async function backfillClientBaseIn(
  tx: DatabaseTransaction,
  now: Date,
): Promise<ClientBaseBackfillReport> {
  const counts: ClientBaseBackfillReport = {
    answersLinkedToExisting: 0,
    answersWithNewClient: 0,
    answersWithoutContact: 0,
    telegramClientsCreated: 0,
    telegramOnExistingClient: 0,
    telegramPurchasesLinked: 0,
    telegramRightsLinked: 0,
    unlinkedWithoutTelegram: 0,
  };

  const answers = await tx
    .select()
    .from(signupAnswers)
    .where(isNull(signupAnswers.customerId));
  for (const answer of answers) {
    const [before] = answer.normalizedEmail
      ? await tx
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.normalizedEmail, answer.normalizedEmail))
      : [];
    const customerId = await ensureClientForAnswer(
      tx,
      {
        country: answer.country,
        email: answer.email,
        fullName: answer.fullName,
        instagram: answer.instagramUsername,
        normalizedEmail: answer.normalizedEmail,
        telegram: answer.telegramUsername,
      },
      now,
    );
    if (!customerId) {
      counts.answersWithoutContact += 1;
      continue;
    }
    await tx
      .update(signupAnswers)
      .set({ customerId })
      .where(eq(signupAnswers.id, answer.id));
    if (before) counts.answersLinkedToExisting += 1;
    else counts.answersWithNewClient += 1;
  }

  // Successful purchases with no client: the Telegram account of the purchase, its
  // rights or its chat joins is all that is known of the person.
  const unlinked = await tx.execute<{ id: string; telegram_user_id: string | null }>(sql`
        SELECT p.id, coalesce(
          nullif(btrim(p.telegram_user_id), ''),
          (SELECT e.telegram_user_id FROM access_entitlements e
            WHERE e.purchase_id = p.id AND e.telegram_user_id IS NOT NULL LIMIT 1),
          (SELECT b.telegram_user_id FROM telegram_user_bindings b
            WHERE b.purchase_id = p.id ORDER BY b.created_at DESC LIMIT 1)
        ) AS telegram_user_id
        FROM purchases p
        WHERE p.customer_id IS NULL AND p.outcome = 'succeeded'
          AND btrim(coalesce(p.customer_email_snapshot, '')) = ''
      `);
  const byAccount = new Map<string, string[]>();
  for (const row of unlinked) {
    if (!row.telegram_user_id) {
      counts.unlinkedWithoutTelegram += 1;
      continue;
    }
    byAccount.set(row.telegram_user_id, [
      ...(byAccount.get(row.telegram_user_id) ?? []),
      row.id,
    ]);
  }

  for (const [telegramUserId, purchaseIds] of byAccount) {
    const [onClient] = await tx.execute<{ id: string }>(sql`
          SELECT DISTINCT p.customer_id AS id FROM purchases p
          WHERE p.customer_id IS NOT NULL AND (
            p.telegram_user_id = ${telegramUserId}
            OR p.id IN (SELECT b.purchase_id FROM telegram_user_bindings b
              WHERE b.telegram_user_id = ${telegramUserId}))
          UNION
          SELECT c.id FROM customers c WHERE c.telegram_user_id = ${telegramUserId}
        `);
    if (onClient) {
      counts.telegramOnExistingClient += 1;
      continue;
    }

    const [named] = await tx.execute<{ handle: string | null }>(sql`
          SELECT coalesce(
            (SELECT b.telegram_username FROM telegram_user_bindings b
              WHERE b.telegram_user_id = ${telegramUserId} AND btrim(coalesce(b.telegram_username, '')) <> ''
              ORDER BY b.created_at DESC LIMIT 1),
            (SELECT e.telegram_username FROM access_entitlements e
              WHERE e.telegram_user_id = ${telegramUserId} AND btrim(coalesce(e.telegram_username, '')) <> ''
              ORDER BY e.created_at DESC LIMIT 1)
          ) AS handle
        `);
    const handle = named?.handle?.trim().replace(/^@+/u, "");
    const [created] = await tx
      .insert(customers)
      .values({
        createdAt: now,
        telegramUserId,
        telegramUsername: handle ? `@${handle}` : null,
        updatedAt: now,
      })
      .returning({ id: customers.id });
    counts.telegramClientsCreated += 1;

    for (const purchaseId of purchaseIds) {
      await tx
        .update(purchases)
        .set({ customerId: created!.id, updatedAt: now })
        .where(eq(purchases.id, purchaseId));
      counts.telegramPurchasesLinked += 1;
      const rights = await tx
        .update(accessEntitlements)
        .set({ customerId: created!.id, updatedAt: now })
        .where(
          sql`${accessEntitlements.purchaseId} = ${purchaseId} AND ${accessEntitlements.customerId} IS NULL`,
        )
        .returning({ id: accessEntitlements.id });
      counts.telegramRightsLinked += rights.length;
    }
  }

  return counts;
}
