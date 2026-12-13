import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { getDatabase } from "./client";
import { readClientGroups } from "./client-groups";
import type { ClientToolResult } from "./client-tools";
import { customerDistinctPairs, customers } from "./schema";

/*
 * Joining two records of one person, and undoing it (owner decisions 2026-12-12):
 * only by Anna's button, never automatically. The record she keeps as the main one
 * stays at the top; the other person's top record points at it. Nothing is copied
 * or rewritten, so «Разъединить» puts every record back as it was.
 */

const refuse = (error: string) => ({ error, ok: false }) as const;
const ordered = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string];

/** Joins the person of `otherId` under the person of `mainId`. */
export async function mergeClients(
  mainId: string,
  otherId: string,
  now = new Date(),
): Promise<ClientToolResult> {
  return getDatabase().transaction(async (tx) => {
    // One join at a time: two at once could point two people at each other.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended('client-merge', 0))`,
    );
    const groups = await readClientGroups(tx);
    const [main, other] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(inArray(customers.id, [mainId, otherId]));
    if (!main || !other) return refuse("not_found");
    const mainRoot = groups.rootOf(mainId);
    const otherRoot = groups.rootOf(otherId);
    if (mainRoot === otherRoot) return refuse("already_merged");

    await tx
      .update(customers)
      .set({ mergedAt: now, mergedIntoId: mainRoot, updatedAt: now })
      .where(eq(customers.id, otherRoot));
    // One person now: a «разные люди» mark between them no longer means anything.
    const [low, high] = ordered(mainRoot, otherRoot);
    await tx
      .delete(customerDistinctPairs)
      .where(
        and(
          eq(customerDistinctPairs.customerId, low),
          eq(customerDistinctPairs.otherCustomerId, high),
        ),
      );
    return { ok: true };
  });
}

/** Takes one record out of its person, with whatever was joined to it. */
export async function unmergeClient(
  customerId: string,
  now = new Date(),
): Promise<ClientToolResult> {
  const rows = await getDatabase()
    .update(customers)
    .set({ mergedAt: null, mergedIntoId: null, updatedAt: now })
    .where(and(eq(customers.id, customerId), isNotNull(customers.mergedIntoId)))
    .returning({ id: customers.id });
  return rows.length ? { ok: true } : refuse("not_merged");
}

/** «Это разные люди»: the pair's hint does not come back. */
export async function markClientsDistinct(
  a: string,
  b: string,
): Promise<ClientToolResult> {
  if (a === b) return refuse("same_record");
  const [customerId, otherCustomerId] = ordered(a, b);
  try {
    await getDatabase()
      .insert(customerDistinctPairs)
      .values({ customerId, otherCustomerId })
      .onConflictDoNothing();
    return { ok: true };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23503"
    ) {
      return refuse("not_found");
    }
    throw error;
  }
}

/** «Вернуть»: the pair may be offered again. */
export async function unmarkClientsDistinct(
  a: string,
  b: string,
): Promise<ClientToolResult> {
  const [customerId, otherCustomerId] = ordered(a, b);
  await getDatabase()
    .delete(customerDistinctPairs)
    .where(
      and(
        eq(customerDistinctPairs.customerId, customerId),
        eq(customerDistinctPairs.otherCustomerId, otherCustomerId),
      ),
    );
  return { ok: true };
}
