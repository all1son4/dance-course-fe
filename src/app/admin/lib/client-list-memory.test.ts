import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { NO_FILTERS } from "./client-list";
import {
  forgetList,
  FRESH_LIST,
  readListMemory,
  rememberList,
} from "./client-list-memory";

const KEY = "admin:clients:list";
let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      removeItem: (key: string) => void stored.delete(key),
      setItem: (key: string, value: string) => void stored.set(key, value),
    },
  };
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

test("a tab with nothing kept starts with a fresh list", () => {
  assert.deepEqual(readListMemory(), FRESH_LIST);
});

test("what the list keeps comes back, patch by patch", () => {
  rememberList({
    filters: { ...NO_FILTERS, country: "PL", mark: "m1", query: "Мила" },
    tab: "soon",
  });
  rememberList({ offset: 1200 });
  rememberList({ lastSeen: "customer:51315cb5-5c62-4107-be19-2010d4945d2e" });
  assert.deepEqual(readListMemory(), {
    filters: { ...NO_FILTERS, country: "PL", mark: "m1", query: "Мила" },
    lastSeen: "customer:51315cb5-5c62-4107-be19-2010d4945d2e",
    offset: 1200,
    repeat: null,
    tab: "soon",
  });
});

test("anything stale or foreign is dropped, so it cannot break the list", () => {
  stored.set(
    KEY,
    JSON.stringify({
      filters: { mark: ["m1"], order: "toString", query: 42, who: "everyone" },
      lastSeen: ["x"],
      offset: -5,
      tab: "archive",
    }),
  );
  assert.deepEqual(readListMemory(), FRESH_LIST);
  stored.set(KEY, "{not json");
  assert.deepEqual(readListMemory(), FRESH_LIST);
});

test("signing out forgets the list", () => {
  rememberList({ filters: { ...NO_FILTERS, query: "anna@example.com" } });
  forgetList();
  assert.equal(stored.has(KEY), false);
  assert.deepEqual(readListMemory(), FRESH_LIST);
});

test("a browser that keeps nothing just starts over", () => {
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    },
  };
  assert.deepEqual(readListMemory(), FRESH_LIST);
  assert.doesNotThrow(() => rememberList({ offset: 10 }));
  assert.doesNotThrow(() => forgetList());
});

test("the entry to repeat is kept with its cards, and a broken one is dropped", () => {
  const repeat = {
    channel: "instagram" as const,
    fromKey: "customer:maria",
    fromName: "Мария К.",
    text: "Позвала на поток 4.0",
    usedBy: ["customer:olga"],
  };
  rememberList({ repeat });
  assert.deepEqual(readListMemory().repeat, repeat);

  stored.set(KEY, JSON.stringify({ repeat: { channel: "fax", text: "x" } }));
  assert.equal(readListMemory().repeat, null);
  stored.set(KEY, JSON.stringify({ repeat: { channel: "email", text: "  " } }));
  assert.equal(readListMemory().repeat, null);

  rememberList({ repeat });
  forgetList();
  assert.equal(readListMemory().repeat, null);
});
