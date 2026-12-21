import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import type { HistoryChannel } from "@/lib/admin/client-history";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * A client's history against a real database: the admin's entries are written on the
 * card's record, read for every record of a joined person, stay with their record after
 * an unjoin, and go when the person is erased; the list shows the latest one; the card
 * puts them with the person's own steps on the site. Invented people only.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().replaceAll("-", "").slice(0, 10);
const history = () => import("@/db/client-history");

after(async () => {
  await client`DELETE FROM purchases WHERE payment_intent_id LIKE ${`pi_ch_${run}_%`}`;
  await client`UPDATE customers SET merged_into_id = NULL, merged_at = NULL WHERE full_name LIKE ${`%${run}`}`;
  await client`DELETE FROM customers WHERE full_name LIKE ${`%${run}`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createClient = async (name: string) => {
  const email = `${name.toLowerCase()}.${run}@example.test`;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name)
    VALUES (${email}, ${email}, ${`${name} ${run}`}) RETURNING id`;
  return { email, id: row!.id, key: `customer:${row!.id}` };
};

const entry = (
  text: string,
  day = "2026-12-19",
  channel: HistoryChannel = "instagram",
) => ({
  channel,
  day,
  text,
});

test("an entry is added, changed and removed only through its own person", async () => {
  const { addHistoryEntry, deleteHistoryEntry, editHistoryEntry, readHistoryEntries } =
    await history();
  const { getDatabase } = await import("@/db/client");
  const maria = await createClient("Maria");
  const olga = await createClient("Olga");

  const added = await addHistoryEntry(maria.id, entry("Позвала на поток 4.0"));
  assert.equal(added.ok, true);
  const id = added.ok ? added.entry.id : "";

  // Another person's card cannot reach it.
  assert.deepEqual(await editHistoryEntry(olga.id, id, entry("чужое")), {
    error: "not_found",
    ok: false,
  });
  assert.deepEqual(await deleteHistoryEntry(olga.id, id), {
    error: "not_found",
    ok: false,
  });

  const edited = await editHistoryEntry(
    maria.id,
    id,
    entry("Ответила", "2026-12-20", "telegram"),
  );
  assert.equal(edited.ok && edited.entry.text, "Ответила");
  assert.deepEqual(
    (await readHistoryEntries(getDatabase(), [maria.id])).map((row) => [
      row.day,
      row.channel,
      row.text,
    ]),
    [["2026-12-20", "telegram", "Ответила"]],
  );

  assert.deepEqual(await deleteHistoryEntry(maria.id, id), { ok: true });
  assert.deepEqual(await readHistoryEntries(getDatabase(), [maria.id]), []);
  assert.deepEqual(await addHistoryEntry(randomUUID(), entry("x")), {
    error: "not_found",
    ok: false,
  });
});

test("a joined person reads every record's entries; after unjoining each stays with its record", async () => {
  const { addHistoryEntry } = await history();
  const { mergeClients, unmergeClient } = await import("@/db/client-merge");
  const { readPersonCard } = await import("@/db/person-data");
  const { listClientBase } = await import("@/db/client-base");
  const main = await createClient("Main");
  const other = await createClient("Other");

  await addHistoryEntry(
    other.id,
    entry("Написала на старую почту", "2026-11-04", "email"),
  );
  assert.deepEqual(await mergeClients(main.id, other.id), { ok: true });
  await addHistoryEntry(main.id, entry("Позвала на 4.0", "2026-12-19"));

  const card = await readPersonCard({ id: main.id, kind: "customer" }, main.key);
  assert.deepEqual(
    card?.history.filter((item) => item.kind === "entry").map((item) => item.day),
    ["2026-12-19", "2026-11-04"],
  );
  const row = (await listClientBase()).clients.find((client) => client.key === main.key);
  assert.deepEqual(row?.lastContact, { channel: "instagram", day: "2026-12-19" });

  assert.deepEqual(await unmergeClient(other.id), { ok: true });
  const apart = await readPersonCard({ id: other.id, kind: "customer" }, other.key);
  assert.deepEqual(
    apart?.history.filter((item) => item.kind === "entry").map((item) => item.day),
    ["2026-11-04"],
  );
});

test("the card puts the admin's entries with the person's purchases; a failed payment stays out", async () => {
  const { addHistoryEntry } = await history();
  const { readPersonCard } = await import("@/db/person-data");
  const buyer = await createClient("Buyer");
  for (const [label, outcome, at] of [
    ["paid", "succeeded", "2026-10-01T09:00:00Z"],
    ["failed", "failed", "2026-12-20T09:00:00Z"],
  ] as const) {
    await client`
      INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status,
        outcome, succeeded_at, first_seen_at, offer_external_id, product_external_id)
      VALUES (${`pi_ch_${run}_${label}`}, ${buyer.id}, 12000, 'pln',
        ${outcome === "succeeded" ? "succeeded" : "requires_payment_method"}, ${outcome},
        ${outcome === "succeeded" ? at : null}, ${at}, 'off_5DxR2mL8qJ4v', 'prd_2QfH8nW5cK3y')`;
  }
  await addHistoryEntry(buyer.id, entry("Спросила про рассрочку", "2026-12-15", "email"));

  const card = await readPersonCard({ id: buyer.id, kind: "customer" }, buyer.key);
  assert.deepEqual(
    card?.history.map((item) =>
      item.kind === "entry" ? `entry ${item.day}` : `${item.type} ${item.day}`,
    ),
    ["entry 2026-12-15", "purchase 2026-10-01"],
  );
  const purchase = card?.history.find((item) => item.kind === "event");
  assert.equal(purchase?.kind === "event" && purchase.purchaseRef, `pi_ch_${run}_paid`);
});

test("erasing a person takes their entries with them", async () => {
  const { addHistoryEntry } = await history();
  const { erasePerson } = await import("@/db/person-erasure");
  const gone = await createClient("Gone");
  await addHistoryEntry(gone.id, entry("Была на пробном", "2026-12-01", "in_person"));

  assert.equal(await erasePerson({ id: gone.id, kind: "customer" }), "erased");
  const rows =
    await client`SELECT 1 FROM customer_history_entries WHERE customer_id = ${gone.id}`;
  assert.equal(rows.length, 0);
});
