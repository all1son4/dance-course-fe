import { eq, sql } from "drizzle-orm";

import { customers } from "./schema";
import type { DatabaseTransaction } from "./transaction";

/*
 * A sign-up answer puts its author in the client base (owner, 2026-12-12): the
 * client with the same email, or a new one. An existing client keeps every value
 * it has; the answer only fills empty fields, and a difference is shown in the
 * card for Anna to settle. The same Instagram on another email is a separate
 * client, offered later as a possible duplicate, never joined here.
 */

export type AnswerContact = {
  country: string | null;
  email: string | null;
  fullName: string;
  /** Lower case, no «@», as the form and the checkout store it. */
  instagram: string | null;
  normalizedEmail: string | null;
  /** With one «@», as the form and the chat join store it. */
  telegram: string | null;
};

/**
 * One customer per address (unique index): two writers of one new address — a
 * payment and an answer, say — take this lock, the payment projection's own, so
 * neither finds nothing and then collides with the other's insert.
 */
export const lockCustomerEmail = (tx: DatabaseTransaction, normalizedEmail: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`customer:${normalizedEmail}`}, 0))`,
  );

/** «Empty» the way a person sees it: nothing, or only spaces. */
const fillEmpty = <T>(column: T, value: string | null) =>
  value ? sql`COALESCE(NULLIF(BTRIM(${column}), ''), ${value})` : undefined;

/**
 * The client of an answer: found by email or created. Without an email a new
 * client is made only when the answer has a handle to know them by; a bare name
 * (a row Anna typed in) stays an answer only.
 */
export async function ensureClientForAnswer(
  tx: DatabaseTransaction,
  contact: AnswerContact,
  now: Date,
): Promise<string | null> {
  const fullName = contact.fullName.trim() || null;

  if (contact.normalizedEmail) {
    await lockCustomerEmail(tx, contact.normalizedEmail);
    const [existing] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.normalizedEmail, contact.normalizedEmail))
      .limit(1);

    if (existing) {
      await tx
        .update(customers)
        .set({
          country: fillEmpty(customers.country, contact.country),
          fullName: fillEmpty(customers.fullName, fullName),
          instagramUsername: fillEmpty(customers.instagramUsername, contact.instagram),
          telegramUsername: fillEmpty(customers.telegramUsername, contact.telegram),
          updatedAt: now,
        })
        .where(eq(customers.id, existing.id));
      return existing.id;
    }
  } else if (!contact.instagram && !contact.telegram) {
    return null;
  }

  const [inserted] = await tx
    .insert(customers)
    .values({
      country: contact.country,
      createdAt: now,
      email: contact.normalizedEmail ? (contact.email?.trim() ?? null) : null,
      fullName,
      instagramUsername: contact.instagram,
      normalizedEmail: contact.normalizedEmail,
      telegramUsername: contact.telegram,
      updatedAt: now,
    })
    .returning({ id: customers.id });

  if (!inserted) throw new Error("answer_client_insert_returned_no_row");
  return inserted.id;
}
