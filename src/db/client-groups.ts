import { customers } from "./schema";
import type { DatabaseExecutor } from "./transaction";

/*
 * Joined records of one person (owner decisions 2026-12-12). A record points at
 * the record it was joined to (`merged_into_id`); the person is the record at the
 * top and everyone under it, however deep. Unjoining clears one pointer, so the
 * record comes back with whatever was joined to it, exactly as before. Each record
 * keeps its own data the whole time. The table is a few hundred rows: read whole.
 */

export type ClientGroups = {
  /** Every record in the person's group, the top one first, by any member's id. */
  membersOf: (customerId: string) => string[];
  /** The top record of a member's group. */
  rootOf: (customerId: string) => string;
  /** The emails of every record in the person's group. */
  emailsOf: (customerId: string) => string[];
};

type Row = { email: string | null; id: string; mergedIntoId: string | null };

export const buildClientGroups = (rows: Row[]): ClientGroups => {
  const parent = new Map(rows.map((row) => [row.id, row.mergedIntoId]));
  const email = new Map(rows.map((row) => [row.id, row.email]));
  const rootOf = (customerId: string) => {
    let current = customerId;
    const seen = new Set<string>();
    // A cycle cannot be written (merges check it); the guard only stops a loop.
    while (parent.get(current) && !seen.has(current)) {
      seen.add(current);
      current = parent.get(current)!;
    }
    return current;
  };
  const members = new Map<string, string[]>();
  for (const row of rows) {
    const root = rootOf(row.id);
    members.set(root, [...(members.get(root) ?? []), row.id]);
  }
  const membersOf = (customerId: string) => {
    const root = rootOf(customerId);
    const group = members.get(root) ?? [customerId];
    return [root, ...group.filter((id) => id !== root)];
  };
  return {
    emailsOf: (customerId) =>
      membersOf(customerId).flatMap((id) => (email.get(id) ? [email.get(id)!] : [])),
    membersOf,
    rootOf,
  };
};

export async function readClientGroups(db: DatabaseExecutor): Promise<ClientGroups> {
  const rows = await db
    .select({
      email: customers.normalizedEmail,
      id: customers.id,
      mergedIntoId: customers.mergedIntoId,
    })
    .from(customers);
  return buildClientGroups(rows);
}
