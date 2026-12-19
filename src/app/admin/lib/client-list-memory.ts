import { byOrder, type ListFilters, NO_FILTERS } from "./client-list";

/*
 * What «Клиенты» keeps while the browser tab is open: across sections and a reload.
 * Signing out forgets it, so the next one to sign in on the tab starts clean.
 */

export type ClientsTab = "all" | "similar" | "soon";

export type ListMemory = {
  filters: ListFilters;
  lastSeen: string;
  offset: number;
  tab: ClientsTab;
};

const LIST_MEMORY_KEY = "admin:clients:list";
const TABS: ClientsTab[] = ["all", "similar", "soon"];

export const FRESH_LIST: ListMemory = {
  filters: NO_FILTERS,
  lastSeen: "",
  offset: 0,
  tab: "all",
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What was kept, with anything stale or foreign (an older shape, a renamed order) dropped. */
export const readListMemory = (): ListMemory => {
  try {
    const saved = JSON.parse(
      window.sessionStorage.getItem(LIST_MEMORY_KEY) ?? "null",
    ) as {
      filters?: Partial<Record<keyof ListFilters, unknown>>;
      lastSeen?: unknown;
      offset?: unknown;
      tab?: unknown;
    } | null;
    if (!saved || typeof saved !== "object") return FRESH_LIST;
    const filters = saved.filters ?? {};
    const order = text(filters.order);
    const who = text(filters.who);
    return {
      filters: {
        country: text(filters.country),
        order: Object.hasOwn(byOrder, order)
          ? (order as ListFilters["order"])
          : NO_FILTERS.order,
        product: text(filters.product),
        query: text(filters.query),
        who: who === "buyers" || who === "forms" ? who : "",
      },
      lastSeen: text(saved.lastSeen),
      offset:
        typeof saved.offset === "number" && saved.offset > 0
          ? Math.round(saved.offset)
          : 0,
      tab: TABS.find((tab) => tab === saved.tab) ?? "all",
    };
  } catch {
    return FRESH_LIST;
  }
};

export const rememberList = (patch: Partial<ListMemory>) => {
  try {
    window.sessionStorage.setItem(
      LIST_MEMORY_KEY,
      JSON.stringify({ ...readListMemory(), ...patch }),
    );
  } catch {
    // A browser that keeps nothing (private mode, full storage) just starts over.
  }
};

export const forgetList = () => {
  try {
    window.sessionStorage.removeItem(LIST_MEMORY_KEY);
  } catch {
    // Nothing kept, nothing to forget.
  }
};
