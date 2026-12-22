import type { ClientListRow } from "@/db/client-base";

/* «Клиенты»: who the list shows and in what order, from the rows the server sent. */

export type Who = "" | "buyers" | "forms";
export type Order = "recent" | "quiet" | "new" | "name" | "contact";

/** The list's orders: the menu's word and the phrase it makes over the list. */
export const ORDERS: { id: Order; label: string; phrase: string }[] = [
  { id: "recent", label: "Были недавно", phrase: "сначала те, кто был недавно" },
  { id: "quiet", label: "Давно не были", phrase: "сначала те, кто давно не был" },
  { id: "new", label: "Новые в базе", phrase: "сначала новые в базе" },
  { id: "name", label: "По имени", phrase: "по имени" },
  {
    id: "contact",
    label: "Давно не связывались",
    phrase: "сначала те, с кем давно не связывались",
  },
];

export const byOrder: Record<Order, (a: ClientListRow, b: ClientListRow) => number> = {
  // Never reached first (the most active of them on top), then the longest silence.
  contact: (a, b) =>
    (a.lastContact?.day ?? "").localeCompare(b.lastContact?.day ?? "") ||
    b.lastActivityIso.localeCompare(a.lastActivityIso),
  name: (a, b) => a.name.localeCompare(b.name, "ru"),
  new: (a, b) => b.sinceIso.localeCompare(a.sinceIso),
  quiet: (a, b) => a.lastActivityIso.localeCompare(b.lastActivityIso),
  recent: (a, b) => b.lastActivityIso.localeCompare(a.lastActivityIso),
};
export type ListFilters = {
  country: string;
  order: Order;
  product: string;
  query: string;
  who: Who;
};
export const NO_FILTERS: ListFilters = {
  country: "",
  order: "recent",
  product: "",
  query: "",
  who: "",
};

export const matchesQuery = (client: ClientListRow, query: string) => {
  const text = [
    client.name,
    client.email,
    ...client.otherEmails,
    client.instagram,
    client.telegram,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
    .every((word) => text.includes(word.replace(/^@+/u, "")));
};

export type Facet = "who" | "product" | "country";

/** Whether a client passes every filter but `skip`: a filter's own counts ignore itself. */
export const passes = (client: ClientListRow, filters: ListFilters, skip?: Facet) =>
  matchesQuery(client, filters.query) &&
  (skip === "who" ||
    !filters.who ||
    (filters.who === "buyers" ? client.buyer : !client.buyer)) &&
  (skip === "product" || !filters.product || client.filters.includes(filters.product)) &&
  (skip === "country" || !filters.country || client.country === filters.country);

export const applyFilters = (clients: ClientListRow[], filters: ListFilters) =>
  clients.filter((client) => passes(client, filters)).sort(byOrder[filters.order]);

export type FacetOption = { count: number; label: string; value: string };

/**
 * A filter's choices from the people the other filters leave, each with how many it
 * would show: no choice that finds nobody, except the one already chosen.
 */
export const facetOptions = (
  clients: ClientListRow[],
  filters: ListFilters,
  facet: Facet,
  valuesOf: (client: ClientListRow) => string[],
  labelOf: (value: string) => string,
): FacetOption[] => {
  const counts = new Map<string, number>();
  for (const client of clients) {
    if (!passes(client, filters, facet)) continue;
    for (const value of valuesOf(client)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const chosen = filters[facet];
  if (chosen && !counts.has(chosen)) counts.set(chosen, 0);
  return [...counts]
    .map(([value, count]) => ({ count, label: labelOf(value), value }))
    .sort((a, b) => a.label.localeCompare(b.label, "ru"));
};
