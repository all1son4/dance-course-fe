import {
  comparePeople,
  distinctPairKey,
  findSimilarPairs,
  type MatchLevel,
  type MatchPerson,
} from "@/lib/admin/client-match";

import { getDatabase } from "./client";
import { buildClientGroups } from "./client-groups";
import { customerDistinctPairs, customers } from "./schema";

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

/**
 * Every person as the matcher reads them: one per main record, with every email
 * of their joined records, and a handle from any record when the main one has none.
 */
export const readMatchPeople = async (): Promise<MatchPerson[]> => {
  const rows = await getDatabase()
    .select({
      email: customers.normalizedEmail,
      fullName: customers.fullName,
      id: customers.id,
      instagram: customers.instagramUsername,
      mergedIntoId: customers.mergedIntoId,
      telegram: customers.telegramUsername,
      telegramUserId: customers.telegramUserId,
    })
    .from(customers);
  const groups = buildClientGroups(rows);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows
    .filter((row) => groups.rootOf(row.id) === row.id)
    .map((row) => {
      const members = groups.membersOf(row.id).map((id) => byId.get(id)!);
      const first = <K extends keyof (typeof rows)[number]>(field: K) =>
        members.map((member) => member[field]).find(Boolean) ?? null;
      return {
        emails: groups.emailsOf(row.id),
        id: row.id,
        instagram: first("instagram") as string | null,
        name: row.fullName ?? (first("fullName") as string | null),
        telegram: first("telegram") as string | null,
        telegramUserId: first("telegramUserId") as string | null,
      };
    });
};

export type SimilarPairView = {
  a: { email: string | null; key: string; name: string };
  b: { email: string | null; key: string; name: string };
  level: MatchLevel;
  reasons: string[];
};

const viewOf = (person: MatchPerson) => ({
  email: person.emails[0] ?? null,
  key: `customer:${person.id}`,
  name: person.name?.trim() || person.emails[0] || "Без имени",
});

/**
 * Every pair worth a look, «почти наверняка» first, and the pairs Anna marked
 * «это разные люди» (kept apart, never offered again unless she brings them back).
 */
export async function listSimilarPairs(): Promise<{
  dismissed: SimilarPairView[];
  pairs: SimilarPairView[];
}> {
  const people = await readMatchPeople();
  const byId = new Map(people.map((person) => [person.id, person]));
  const groupsRows = await getDatabase()
    .select({
      id: customers.id,
      mergedIntoId: customers.mergedIntoId,
      email: customers.normalizedEmail,
    })
    .from(customers);
  const groups = buildClientGroups(groupsRows);
  const marked = await getDatabase().select().from(customerDistinctPairs);
  // A mark made between records later joined elsewhere still names their people.
  const distinct = new Set(
    marked.map((pair) =>
      distinctPairKey(
        groups.rootOf(pair.customerId),
        groups.rootOf(pair.otherCustomerId),
      ),
    ),
  );
  const pairs = findSimilarPairs(people, distinct).map((pair) => ({
    a: viewOf(byId.get(pair.a)!),
    b: viewOf(byId.get(pair.b)!),
    level: pair.level,
    reasons: pair.reasons,
  }));
  const dismissed = [...distinct].flatMap((key) => {
    const [a, b] = key.split("|");
    const left = a ? byId.get(a) : undefined;
    const right = b ? byId.get(b) : undefined;
    if (!left || !right || left.id === right.id) return [];
    const pair = comparePeople(left, right);
    return [
      {
        a: viewOf(left),
        b: viewOf(right),
        level: pair?.level ?? ("maybe" as const),
        reasons: pair?.reasons ?? [],
      },
    ];
  });
  return { dismissed, pairs };
}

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
