import assert from "node:assert/strict";
import test from "node:test";

import type { ClientListRow } from "@/db/client-base";

import {
  applyFilters,
  dropGoneMark,
  facetOptions,
  markValues,
  NO_FILTERS,
  NO_MARKS,
} from "./client-list";

const row = (patch: Partial<ClientListRow>): ClientListRow => ({
  buyer: false,
  country: null,
  deletesOnIso: null,
  email: null,
  filters: [],
  highlight: { kind: "arrival" } as unknown as ClientListRow["highlight"],
  instagram: null,
  keptReason: null,
  key: "customer:x",
  lastActivityIso: "2026-12-01T10:00:00.000Z",
  lastContact: null,
  markIds: [],
  name: "Без имени",
  otherEmails: [],
  purchases: 0,
  sinceIso: "2026-12-01T10:00:00.000Z",
  soon: false,
  telegram: null,
  ...patch,
});

const maria = row({
  buyer: true,
  country: "PL",
  email: "maria@example.com",
  filters: ["product:hub"],
  instagram: "maria.dance",
  key: "customer:maria",
  lastActivityIso: "2026-12-10T10:00:00.000Z",
  name: "Мария Ковальска",
  sinceIso: "2026-01-01T10:00:00.000Z",
});
const olga = row({
  country: "PL",
  key: "customer:olga",
  lastActivityIso: "2026-12-12T10:00:00.000Z",
  name: "Ольга Нова",
  sinceIso: "2026-11-01T10:00:00.000Z",
  telegram: "olga_n",
});
const eva = row({
  buyer: true,
  country: "CZ",
  filters: ["product:hub", "cohort:3"],
  key: "customer:eva",
  lastActivityIso: "2026-12-05T10:00:00.000Z",
  name: "Ева Тарова",
  otherEmails: ["eva.old@example.com"],
  sinceIso: "2026-06-01T10:00:00.000Z",
});
const all = [maria, olga, eva];
const keys = (rows: ClientListRow[]) => rows.map((client) => client.key);

test("the list's orders: recent first by default, then quiet, new and by name", () => {
  assert.deepEqual(keys(applyFilters(all, NO_FILTERS)), [
    "customer:olga",
    "customer:maria",
    "customer:eva",
  ]);
  assert.deepEqual(keys(applyFilters(all, { ...NO_FILTERS, order: "quiet" })), [
    "customer:eva",
    "customer:maria",
    "customer:olga",
  ]);
  assert.deepEqual(keys(applyFilters(all, { ...NO_FILTERS, order: "new" })), [
    "customer:olga",
    "customer:eva",
    "customer:maria",
  ]);
  assert.deepEqual(keys(applyFilters(all, { ...NO_FILTERS, order: "name" })), [
    "customer:eva",
    "customer:maria",
    "customer:olga",
  ]);
});

test("search finds every word anywhere, with or without «@», in any case", () => {
  const found = (query: string) => keys(applyFilters(all, { ...NO_FILTERS, query }));
  assert.deepEqual(found("мария КОВАЛЬСКА"), ["customer:maria"]);
  assert.deepEqual(found("@olga_n"), ["customer:olga"]);
  assert.deepEqual(found("eva.old"), ["customer:eva"]);
  assert.deepEqual(found("мария ева"), []);
});

test("who, product and country narrow each other", () => {
  const shown = (patch: Partial<typeof NO_FILTERS>) =>
    keys(applyFilters(all, { ...NO_FILTERS, ...patch }));
  assert.deepEqual(shown({ who: "buyers" }), ["customer:maria", "customer:eva"]);
  assert.deepEqual(shown({ who: "forms" }), ["customer:olga"]);
  assert.deepEqual(shown({ product: "product:hub", country: "CZ" }), ["customer:eva"]);
});

test("a filter's counts ignore itself, and a chosen option that finds nobody stays", () => {
  const countries = (filters: typeof NO_FILTERS) =>
    facetOptions(
      all,
      filters,
      "country",
      (client) => (client.country ? [client.country] : []),
      (code) => code,
    );
  assert.deepEqual(countries({ ...NO_FILTERS, country: "PL" }), [
    { count: 1, label: "CZ", value: "CZ" },
    { count: 2, label: "PL", value: "PL" },
  ]);
  assert.deepEqual(countries({ ...NO_FILTERS, country: "DE", who: "forms" }), [
    { count: 0, label: "DE", value: "DE" },
    { count: 1, label: "PL", value: "PL" },
  ]);
});

test("«давно не связывались»: never reached first, the most active of them on top, then the oldest contact", () => {
  const quiet = row({
    key: "customer:quiet",
    lastActivityIso: "2026-01-01T10:00:00.000Z",
  });
  const busy = row({ key: "customer:busy", lastActivityIso: "2026-12-10T10:00:00.000Z" });
  const old = row({
    key: "customer:old",
    lastContact: { channel: "telegram", day: "2026-11-04" },
  });
  const fresh = row({
    key: "customer:fresh",
    lastContact: { channel: "instagram", day: "2026-12-20" },
  });
  assert.deepEqual(
    applyFilters([fresh, quiet, old, busy], { ...NO_FILTERS, order: "contact" }).map(
      (client) => client.key,
    ),
    ["customer:busy", "customer:quiet", "customer:old", "customer:fresh"],
  );
});

test("a mark shows everyone who has it, «без меток» everyone without one", () => {
  const both = { ...maria, markIds: ["write", "offline"] };
  const one = { ...eva, markIds: ["offline"] };
  const people = [both, olga, one];
  const shown = (patch: Partial<typeof NO_FILTERS>) =>
    keys(applyFilters(people, { ...NO_FILTERS, ...patch }));
  assert.deepEqual(shown({ mark: "offline" }), ["customer:maria", "customer:eva"]);
  assert.deepEqual(shown({ mark: "write" }), ["customer:maria"]);
  assert.deepEqual(shown({ mark: NO_MARKS }), ["customer:olga"]);
  assert.deepEqual(shown({ country: "CZ", mark: "offline" }), ["customer:eva"]);

  const counts = (patch: Partial<typeof NO_FILTERS>) =>
    Object.fromEntries(
      facetOptions(
        people,
        { ...NO_FILTERS, ...patch },
        "mark",
        markValues,
        (id) => id,
      ).map(({ count, value }) => [value, count]),
    );
  assert.deepEqual(counts({ mark: "write" }), { none: 1, offline: 2, write: 1 });
  assert.deepEqual(counts({ country: "CZ" }), { offline: 1 });
});

test("the open person keeps their place when the filters no longer show them", () => {
  const filters = { ...NO_FILTERS, country: "PL" };
  assert.deepEqual(keys(applyFilters(all, filters, "customer:eva")), [
    "customer:olga",
    "customer:maria",
    "customer:eva",
  ]);
  assert.deepEqual(keys(applyFilters([maria, olga], filters, "customer:eva")), [
    "customer:olga",
    "customer:maria",
  ]);
});

test("a chosen mark that is gone is dropped, the other filters stay", () => {
  const chosen = { ...NO_FILTERS, country: "PL", mark: "write" };
  assert.equal(dropGoneMark(chosen, [{ id: "write" }]), chosen);
  assert.deepEqual(dropGoneMark(chosen, []), { ...chosen, mark: "" });
  const without = { ...NO_FILTERS, mark: NO_MARKS };
  assert.equal(dropGoneMark(without, []), without);
});
