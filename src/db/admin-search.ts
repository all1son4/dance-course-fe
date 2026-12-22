import { SEARCH_LENGTH } from "@/lib/admin/search-tokens";

import { type PurchaseSearchResult, searchPurchases } from "./admin-sales";
import { type PersonSearchResult, searchPeople } from "./person-data";
import { type AnswerSearchResult, searchSignupAnswers } from "./signup-forms-admin";

/*
 * The one search in the admin's top bar: a few people, sales and form answers for the
 * same words. A short list to go somewhere from; each section keeps its own full search.
 */

export type AdminSearchResults = {
  answers: AnswerSearchResult[];
  people: PersonSearchResult[];
  purchases: PurchaseSearchResult[];
};

const LIMITS = { answers: 3, people: 4, purchases: 4 } as const;

export const searchAdmin = async (typed: string): Promise<AdminSearchResults> => {
  const query = typed.trim().slice(0, SEARCH_LENGTH.max);
  if (query.length < SEARCH_LENGTH.min) return { answers: [], people: [], purchases: [] };

  const [people, purchases, answers] = await Promise.all([
    searchPeople(query, LIMITS.people),
    searchPurchases(query, LIMITS.purchases),
    searchSignupAnswers(query, LIMITS.answers),
  ]);
  return { answers, people, purchases };
};
