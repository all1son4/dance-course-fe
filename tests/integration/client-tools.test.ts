import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * the admin's tools in the client base against a real database: the note, contacts
 * she corrects (one record per address), people she adds by hand (their 24 months
 * start that day), «Взять это», and her marks (unique by name, colour by position,
 * ticks gone with the mark). Invented people only.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().replaceAll("-", "").slice(0, 10);
const tools = () => import("@/db/client-tools");

after(async () => {
  await client`DELETE FROM customer_marks WHERE label LIKE ${`%${run}`}`;
  await client`DELETE FROM customers WHERE full_name LIKE ${`%${run}%`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createClient = async (name: string, email: string | null) => {
  const [row] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name)
    VALUES (${email}, ${email}, ${`${name} ${run}`}) RETURNING id`;
  return row!.id;
};

const contacts = (name: string, fields: Partial<{ email: string | null }> = {}) => ({
  country: "PL",
  email: null,
  fullName: `${name} ${run}`,
  instagram: `${name.toLowerCase()}.${run}`,
  telegram: null,
  ...fields,
});

test("the note is saved, and an empty one is none", async () => {
  const { saveClientNote } = await tools();
  const id = await createClient("Note", `note.${run}@example.test`);

  assert.deepEqual(await saveClientNote(id, "Ждёт летний интенсив"), { ok: true });
  const [saved] = await client<
    { note: string | null }[]
  >`SELECT note FROM customers WHERE id = ${id}`;
  assert.equal(saved?.note, "Ждёт летний интенсив");

  await saveClientNote(id, "");
  const [cleared] = await client<
    { note: string | null }[]
  >`SELECT note FROM customers WHERE id = ${id}`;
  assert.equal(cleared?.note, null);
  assert.deepEqual(await saveClientNote(randomUUID(), "x"), {
    error: "not_found",
    ok: false,
  });
});

test("contacts change, but an address another client holds is refused with its holder", async () => {
  const { updateClientContacts } = await tools();
  const holder = await createClient("Holder", `holder.${run}@example.test`);
  const id = await createClient("Edited", `edited.${run}@example.test`);

  assert.deepEqual(
    await updateClientContacts(
      id,
      contacts("Edited", { email: `Holder.${run}@Example.test` }),
    ),
    {
      details: { key: `customer:${holder}`, name: `Holder ${run}` },
      error: "email_taken",
      ok: false,
    },
  );
  assert.deepEqual(
    await updateClientContacts(
      id,
      contacts("Renamed", { email: `new.${run}@example.test` }),
    ),
    { ok: true },
  );
  const [row] = await client<
    { email: string; fullName: string; instagram: string; normalized: string }[]
  >`
    SELECT email, normalized_email AS normalized, full_name AS "fullName",
      instagram_username AS instagram
    FROM customers WHERE id = ${id}`;
  assert.deepEqual(row, {
    email: `new.${run}@example.test`,
    fullName: `Renamed ${run}`,
    instagram: `renamed.${run}`,
    normalized: `new.${run}@example.test`,
  });
  // No contact left at all is refused.
  assert.deepEqual(
    await updateClientContacts(id, { ...contacts("Renamed"), instagram: null }),
    { error: "contact_required", ok: false },
  );
});

test("a person added by hand counts from that day; a taken address names its holder", async () => {
  const { addClientByHand } = await tools();
  const holder = await createClient("Taken", `taken.${run}@example.test`);
  const now = new Date("2027-02-03T10:00:00Z");

  const added = await addClientByHand(contacts("Hand"), now);
  assert.equal(added.ok, true);
  const id = added.ok ? added.key.replace("customer:", "") : "";
  const [row] = await client<
    { addedByHand: boolean; createdAt: Date; email: string | null }[]
  >`
    SELECT added_by_hand AS "addedByHand", created_at AS "createdAt", email
    FROM customers WHERE id = ${id}`;
  assert.deepEqual(row, { addedByHand: true, createdAt: now, email: null });

  assert.deepEqual(
    await addClientByHand(contacts("Again", { email: `taken.${run}@example.test` })),
    {
      details: { key: `customer:${holder}`, name: `Taken ${run}` },
      error: "email_taken",
      ok: false,
    },
  );
  assert.deepEqual(await addClientByHand({ ...contacts("Nobody"), instagram: null }), {
    error: "contact_required",
    ok: false,
  });
});

test("«Взять это» writes one field and leaves the rest", async () => {
  const { takeClientValue } = await tools();
  const id = await createClient("Take", `take.${run}@example.test`);
  await client`UPDATE customers SET country = 'PL' WHERE id = ${id}`;

  assert.deepEqual(await takeClientValue(id, "country", "CZ"), { ok: true });
  const [row] = await client<{ country: string; name: string }[]>`
    SELECT country, full_name AS name FROM customers WHERE id = ${id}`;
  assert.deepEqual(row, { country: "CZ", name: `Take ${run}` });
});

test("marks: unique by name, positions only grow, ticks go with the mark", async () => {
  const {
    addClientMark,
    deleteClientMark,
    listClientMarks,
    renameClientMark,
    setClientMark,
  } = await tools();
  const id = await createClient("Marked", `marked.${run}@example.test`);

  assert.deepEqual(await addClientMark(`Регулярно ${run}`), { ok: true });
  assert.deepEqual(await addClientMark(`Офлайн ${run}`), { ok: true });
  assert.deepEqual(await addClientMark(`регулярно ${run}`), {
    error: "mark_exists",
    ok: false,
  });
  const mine = (await listClientMarks()).filter((mark) => mark.label.endsWith(run));
  assert.equal(mine.length, 2);
  assert.ok(mine[1]!.position > mine[0]!.position);

  assert.deepEqual(await renameClientMark(mine[0]!.id, `Офлайн ${run}`), {
    error: "mark_exists",
    ok: false,
  });
  assert.deepEqual(await renameClientMark(mine[0]!.id, `Ходит ${run}`), { ok: true });

  assert.deepEqual(await setClientMark(id, mine[0]!.id, true), { ok: true });
  assert.deepEqual(await setClientMark(id, mine[0]!.id, true), { ok: true });
  const ticks = async () =>
    (
      await client<{ total: number }[]>`
        SELECT count(*)::int AS total FROM customer_mark_links WHERE customer_id = ${id}`
    )[0]!.total;
  assert.equal(await ticks(), 1);

  await deleteClientMark(mine[0]!.id);
  assert.equal(await ticks(), 0);
  // A later mark never takes a removed one's position, so no colour moves.
  assert.deepEqual(await addClientMark(`Новая ${run}`), { ok: true });
  const after = (await listClientMarks()).find((mark) => mark.label === `Новая ${run}`);
  assert.ok(after && after.position > mine[1]!.position);
});
