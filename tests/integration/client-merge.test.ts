import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabase, getDatabaseClient } from "@/db/client";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * Joining two records of one person against a real
 * database: the list shows one person with both records' purchases; «Мой доступ»
 * by either email shows both; the broadcast sends one letter; erasure takes both;
 * and «Разъединить» puts every record back exactly, even when a joined record had
 * records joined to it. «Это разные люди» keeps a pair from coming back.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().replaceAll("-", "").slice(0, 10);

after(async () => {
  await client`DELETE FROM purchases WHERE payment_intent_id LIKE ${`pi_cm_${run}_%`}`;
  await client`UPDATE customers SET merged_into_id = NULL, merged_at = NULL WHERE full_name LIKE ${`%${run}`}`;
  await client`DELETE FROM customers WHERE full_name LIKE ${`%${run}`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const createClient = async (name: string) => {
  const email = `${name.toLowerCase()}.${run}@example.test`;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email, full_name)
    VALUES (${email}, ${email}, ${`${name} ${run}`}) RETURNING id`;
  return { email, id: row!.id };
};

const buy = async (customerId: string, label: string, at: string) => {
  await client`
    INSERT INTO purchases (payment_intent_id, customer_id, amount_minor, currency, stripe_status,
      outcome, succeeded_at, first_seen_at, offer_external_id, product_external_id)
    VALUES (${`pi_cm_${run}_${label}`}, ${customerId}, 12000, 'pln', 'succeeded', 'succeeded',
      ${at}, ${at}, 'off_5DxR2mL8qJ4v', 'prd_2QfH8nW5cK3y')`;
};

const merge = () => import("@/db/client-merge");

test("a joined person is one row, one card and one «Мой доступ»; unjoining restores both", async () => {
  const { mergeClients, unmergeClient } = await merge();
  const { listClientBase } = await import("@/db/client-base");
  const { readPersonCard } = await import("@/db/person-data");
  const { findMyAccessCustomerIdByEmail, readMyAccessSnapshot } =
    await import("@/db/my-access");
  const main = await createClient("Main");
  const other = await createClient("Other");
  await buy(main.id, "main", "2026-08-01T10:00:00Z");
  await client`UPDATE customers SET telegram_username = ${`@other_${run}`} WHERE id = ${other.id}`;
  // The other record never bought: by its email alone «Мой доступ» does not open.
  assert.equal(await findMyAccessCustomerIdByEmail(getDatabase(), other.email), null);

  assert.deepEqual(await mergeClients(main.id, other.id), { ok: true });

  const rows = (await listClientBase()).clients.filter((row) => row.name.endsWith(run));
  assert.deepEqual(
    rows.map((row) => [row.key, row.purchases, row.email, row.otherEmails]),
    [[`customer:${main.id}`, 1, main.email, [other.email]]],
  );
  const card = await readPersonCard(
    { id: other.id, kind: "customer" },
    `customer:${other.id}`,
  );
  assert.equal(card?.client?.id, main.id);
  // A link to the joined record lands on the person it was joined to.
  assert.equal(card?.key, `customer:${main.id}`);
  assert.deepEqual(
    card?.client?.linked.map((record) => record.key),
    [`customer:${other.id}`],
  );
  assert.deepEqual([...(card?.emails ?? [])].sort(), [main.email, other.email].sort());
  // The joined record's handle is not lost: it is offered, the main record's stays main.
  assert.deepEqual(card?.telegram, []);
  assert.deepEqual(
    card?.client?.choices
      .find((choice) => choice.field === "telegram")
      ?.options.map(({ source, value }) => ({ source, value })),
    [{ source: "присоединённая запись", value: `other_${run}` }],
  );

  // By the other email, the page opens and shows the main record's purchase.
  const openedBy = await findMyAccessCustomerIdByEmail(getDatabase(), other.email);
  assert.equal(openedBy, other.id);
  const snapshot = await readMyAccessSnapshot(getDatabase(), other.id);
  assert.equal(snapshot?.purchases.length, 1);
  assert.equal(snapshot?.customerFullName, `Main ${run}`);

  assert.deepEqual(await unmergeClient(other.id), { ok: true });
  assert.equal(await findMyAccessCustomerIdByEmail(getDatabase(), other.email), null);
  assert.equal(
    (await readMyAccessSnapshot(getDatabase(), other.id))?.purchases.length,
    0,
  );
  const apart = (await listClientBase()).clients.filter((row) => row.name.endsWith(run));
  assert.equal(apart.length, 2);
  assert.deepEqual(await unmergeClient(other.id), { error: "not_merged", ok: false });
});

test("unjoining a record brings back what was joined to it; no person joins itself", async () => {
  const { mergeClients, unmergeClient } = await merge();
  const { readClientGroups } = await import("@/db/client-groups");
  const a = await createClient("ChainA");
  const b = await createClient("ChainB");
  const c = await createClient("ChainC");

  await mergeClients(a.id, b.id);
  await mergeClients(c.id, b.id);
  let groups = await readClientGroups(getDatabase());
  assert.deepEqual([...groups.membersOf(b.id)].sort(), [a.id, b.id, c.id].sort());
  assert.equal(groups.rootOf(b.id), c.id);
  assert.deepEqual(await mergeClients(a.id, c.id), {
    error: "already_merged",
    ok: false,
  });

  // A leaves C with B still joined to it: exactly the person A was before.
  await unmergeClient(a.id);
  groups = await readClientGroups(getDatabase());
  assert.deepEqual([...groups.membersOf(a.id)].sort(), [a.id, b.id].sort());
  assert.deepEqual(groups.membersOf(c.id), [c.id]);
});

test("the broadcast writes one letter to the newest purchase's address, held by any unsubscribe", async () => {
  const { onePerPerson } = await import("@/db/cohort-invite-broadcast");
  const { buildClientGroups } = await import("@/db/client-groups");
  const groups = buildClientGroups([
    { email: "old@example.test", id: "main", mergedIntoId: null },
    { email: "new@example.test", id: "other", mergedIntoId: "main" },
    { email: "alone@example.test", id: "alone", mergedIntoId: null },
  ]);
  const owners = new Map([
    ["old@example.test", "main"],
    ["new@example.test", "other"],
    ["alone@example.test", "alone"],
  ]);
  const row = (email: string, fields: object) => ({
    blocked: false,
    campaignStatus: null,
    customerId: owners.get(email) ?? null,
    email,
    fullName: email,
    hubActive: false,
    lastPaidAt: "2026-01-01T00:00:00Z",
    locale: "ru",
    paidCurrentCohort: false,
    paidPreviousCohort: false,
    standaloneHubActive: false,
    ...fields,
  });

  const merged = onePerPerson(
    [
      row("old@example.test", { paidPreviousCohort: true }),
      row("new@example.test", { blocked: true, lastPaidAt: "2026-11-01T00:00:00Z" }),
      row("alone@example.test", {}),
    ],
    groups,
    owners,
  );
  assert.deepEqual(
    merged.map((entry) => [entry.email, entry.blocked, entry.paidPreviousCohort]),
    [
      ["alone@example.test", false, false],
      ["new@example.test", true, true],
    ],
  );
});

test("erasing a joined person takes every record; «разные люди» keeps a pair away", async () => {
  const { markClientsDistinct, mergeClients, unmarkClientsDistinct } = await merge();
  const { erasePerson } = await import("@/db/person-erasure");
  const { listSimilarPairs } = await import("@/db/client-similar");
  const main = await createClient("Erased");
  const other = await createClient("ErasedToo");
  await mergeClients(main.id, other.id);

  assert.equal(await erasePerson({ id: main.id, kind: "customer" }), "erased");
  const [left] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM customers WHERE id IN (${main.id}, ${other.id})`;
  assert.equal(left?.total, 0);

  // Two people with the same Instagram: offered, marked apart, brought back.
  const one = await createClient("SameIg");
  const two = await createClient("SameIgToo");
  await client`UPDATE customers SET instagram_username = ${`same.${run}`} WHERE id IN (${one.id}, ${two.id})`;
  const offered = async () =>
    (await listSimilarPairs()).pairs.some(
      (pair) =>
        [pair.a.key, pair.b.key].sort().join() ===
        [`customer:${one.id}`, `customer:${two.id}`].sort().join(),
    );
  assert.equal(await offered(), true);
  await markClientsDistinct(two.id, one.id);
  assert.equal(await offered(), false);
  assert.ok(
    (await listSimilarPairs()).dismissed.some(
      (pair) => pair.a.key === `customer:${[one.id, two.id].sort()[0]}`,
    ),
  );
  await unmarkClientsDistinct(one.id, two.id);
  assert.equal(await offered(), true);
});
