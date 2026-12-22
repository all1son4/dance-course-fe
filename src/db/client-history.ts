import { and, asc, desc, eq, inArray } from "drizzle-orm";

import type {
  HistoryChannel,
  HistoryEntry,
  HistoryEntryInput,
} from "@/lib/admin/client-history";

import { getDatabase } from "./client";
import { readClientGroups } from "./client-groups";
import type { ClientToolResult } from "./client-tools";
import { customerHistoryEntries, customers } from "./schema";

/*
 * The admin's own entries in a client's history. An entry is written on the record the
 * card shows (the person's main record); the card and the list read the entries of every
 * record of the person, as they read marks. After an unjoin an entry stays with the
 * record it was written on. Entries go with the record (ON DELETE CASCADE).
 */

type Reader = Pick<ReturnType<typeof getDatabase>, "select" | "selectDistinctOn">;

const toEntry = (row: typeof customerHistoryEntries.$inferSelect): HistoryEntry => ({
  channel: row.channel,
  createdAtIso: row.createdAt.toISOString(),
  day: row.happenedOn,
  id: row.id,
  kind: "entry",
  text: row.text,
});

/** The entries written on these records, newest day first. */
export async function readHistoryEntries(
  db: Reader,
  customerIds: string[],
): Promise<HistoryEntry[]> {
  if (!customerIds.length) return [];
  const rows = await db
    .select()
    .from(customerHistoryEntries)
    .where(inArray(customerHistoryEntries.customerId, customerIds))
    .orderBy(
      desc(customerHistoryEntries.happenedOn),
      desc(customerHistoryEntries.createdAt),
    );
  return rows.map(toEntry);
}

/** Each record's latest entry: the day and the channel, for the list's «Связь» line. */
export async function readLastContacts(
  db: Reader,
): Promise<Map<string, { channel: HistoryChannel; day: string }>> {
  const rows = await db
    .selectDistinctOn([customerHistoryEntries.customerId], {
      channel: customerHistoryEntries.channel,
      customerId: customerHistoryEntries.customerId,
      day: customerHistoryEntries.happenedOn,
    })
    .from(customerHistoryEntries)
    .orderBy(
      asc(customerHistoryEntries.customerId),
      desc(customerHistoryEntries.happenedOn),
      desc(customerHistoryEntries.createdAt),
    );
  return new Map(
    rows.map((row) => [row.customerId, { channel: row.channel, day: row.day }]),
  );
}

export async function addHistoryEntry(
  customerId: string,
  input: HistoryEntryInput,
): Promise<ClientToolResult<{ entry: HistoryEntry }>> {
  const db = getDatabase();
  const [record] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId));
  if (!record) return { error: "not_found", ok: false };
  const [row] = await db
    .insert(customerHistoryEntries)
    .values({
      channel: input.channel,
      customerId,
      happenedOn: input.day,
      text: input.text,
    })
    .returning();
  return { entry: toEntry(row!), ok: true };
}

/** An entry of this person (any of their records), or null when it is gone. */
const personEntry = async (customerId: string, entryId: string) => {
  const db = getDatabase();
  const members = (await readClientGroups(db)).membersOf(customerId);
  const [row] = await db
    .select({ id: customerHistoryEntries.id })
    .from(customerHistoryEntries)
    .where(
      and(
        eq(customerHistoryEntries.id, entryId),
        inArray(customerHistoryEntries.customerId, members),
      ),
    );
  return row ?? null;
};

export async function editHistoryEntry(
  customerId: string,
  entryId: string,
  input: HistoryEntryInput,
  now = new Date(),
): Promise<ClientToolResult<{ entry: HistoryEntry }>> {
  if (!(await personEntry(customerId, entryId))) return { error: "not_found", ok: false };
  const [row] = await getDatabase()
    .update(customerHistoryEntries)
    .set({
      channel: input.channel,
      happenedOn: input.day,
      text: input.text,
      updatedAt: now,
    })
    .where(eq(customerHistoryEntries.id, entryId))
    .returning();
  return row ? { entry: toEntry(row), ok: true } : { error: "not_found", ok: false };
}

export async function deleteHistoryEntry(
  customerId: string,
  entryId: string,
): Promise<ClientToolResult> {
  if (!(await personEntry(customerId, entryId))) return { error: "not_found", ok: false };
  await getDatabase()
    .delete(customerHistoryEntries)
    .where(eq(customerHistoryEntries.id, entryId));
  return { ok: true };
}
