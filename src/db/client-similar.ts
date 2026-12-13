import { isNull } from "drizzle-orm";

import {
  comparePeople,
  type MatchLevel,
  type MatchPerson,
} from "@/lib/admin/client-match";

import { getDatabase } from "./client";
import { customers } from "./schema";

/*
 * Possible duplicates in the client base (owner decisions 2026-12-12). The whole
 * base is a few hundred records, so they are compared in memory with the rules of
 * `client-match.ts`; nothing is stored but the pairs Anna marks «разные люди».
 */

export type SimilarClient = {
  email: string | null;
  key: string;
  level: MatchLevel;
  name: string;
  reasons: string[];
};

/** Every client as the matcher reads them: the main records only. */
export const readMatchPeople = async (): Promise<MatchPerson[]> => {
  const rows = await getDatabase()
    .select({
      email: customers.normalizedEmail,
      fullName: customers.fullName,
      id: customers.id,
      instagram: customers.instagramUsername,
      telegram: customers.telegramUsername,
      telegramUserId: customers.telegramUserId,
    })
    .from(customers)
    .where(isNull(customers.mergedIntoId));
  return rows.map((row) => ({
    emails: row.email ? [row.email] : [],
    id: row.id,
    instagram: row.instagram,
    name: row.fullName,
    telegram: row.telegram,
    telegramUserId: row.telegramUserId,
  }));
};

/** Clients who may be the person Anna is about to add, «почти наверняка» first. */
export async function findClientsLike(
  draft: Omit<MatchPerson, "id">,
): Promise<SimilarClient[]> {
  const people = await readMatchPeople();
  const candidate: MatchPerson = { ...draft, id: "" };
  return people
    .flatMap((person) => {
      const pair = comparePeople(candidate, person);
      return pair
        ? [
            {
              email: person.emails[0] ?? null,
              key: `customer:${person.id}`,
              level: pair.level,
              name: person.name?.trim() || person.emails[0] || "Без имени",
              reasons: pair.reasons,
            },
          ]
        : [];
    })
    .sort((a, b) => (a.level === b.level ? 0 : a.level === "sure" ? -1 : 1))
    .slice(0, 3);
}
