import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";

import postgres from "postgres";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * Migration 0038 folds a customer copy left by two racing Stripe events into the row
 * that keeps the purchases, and leaves alone two people who share an inbox. The
 * migration already ran on this database (nothing to merge then); its statements are
 * run again here on rows made for the purpose, inside a transaction that is rolled
 * back. Since migration 0040 the email index is unique, so the replay runs on
 * temporary copies of the four tables it touches, without their indexes and keys:
 * the rows of 2026-12-09, two per address, can only exist there.
 */

/** The tables 0038 reads and writes; a temporary table of the same name hides the real one. */
const REPLAY_TABLES = ["customers", "purchases", "access_entitlements", "signup_answers"];

const client = postgres(getRequiredTestDatabaseUrl(), { max: 2, prepare: false });
const ROLLBACK = new Error("rollback_customer_copies_fixture");

after(async () => {
  await client.end();
});

const statements = readFileSync(
  path.join(process.cwd(), "drizzle/0038_merge_racing_customer_copies.sql"),
  "utf8",
)
  .split("--> statement-breakpoint")
  .map((statement) => statement.trim())
  .filter(Boolean);

test("a racing copy is merged into the row with the purchase; a shared inbox stays apart", async () => {
  const run = randomUUID().slice(0, 8);
  const racingEmail = `race-${run}@example.test`;
  const sharedEmail = `shared-${run}@example.test`;

  await assert.rejects(
    client.begin(async (sql) => {
      for (const table of REPLAY_TABLES) {
        await sql`CREATE TEMP TABLE ${sql(table)} (LIKE ${sql(`public.${table}`)} INCLUDING DEFAULTS) ON COMMIT DROP`;
      }
      const [kept] = await sql<{ id: string }[]>`
        INSERT INTO customers (email, normalized_email, full_name, created_at)
        VALUES (${racingEmail}, ${racingEmail}, 'Race Buyer', '2026-12-09T10:00:00Z')
        RETURNING id`;
      const [copy] = await sql<{ id: string }[]>`
        INSERT INTO customers (email, normalized_email, telegram_username, created_at)
        VALUES (${racingEmail}, ${racingEmail}, '@race_buyer', '2026-12-09T10:00:00.400Z')
        RETURNING id`;
      const [purchase] = await sql<{ id: string }[]>`
        INSERT INTO purchases (payment_intent_id, customer_id, customer_email_snapshot,
          amount_minor, currency, stripe_status, outcome)
        VALUES (${`pi_race_${run}`}, ${kept!.id}, ${racingEmail}, 1000, 'pln', 'succeeded', 'succeeded')
        RETURNING id`;
      await sql`
        INSERT INTO access_entitlements (purchase_id, customer_id, access_key, delivery_channel,
          access_workflow, status, external_target_type)
        VALUES (${purchase!.id}, ${copy!.id}, 'primary', 'telegram', 'telegram-chat', 'pending',
          'telegram_chat')`;
      // Two people, one inbox: a day apart, so not a race.
      await sql`
        INSERT INTO customers (email, normalized_email, full_name, created_at)
        VALUES (${sharedEmail}, ${sharedEmail}, 'First Person', '2026-12-01T10:00:00Z'),
               (${sharedEmail}, ${sharedEmail}, 'Second Person', '2026-12-02T10:00:00Z')`;

      for (const statement of statements) await sql.unsafe(statement);

      const racing = await sql<{ id: string; telegram_username: string | null }[]>`
        SELECT id, telegram_username FROM customers WHERE normalized_email = ${racingEmail}`;
      assert.deepEqual([...racing], [{ id: kept!.id, telegram_username: "@race_buyer" }]);

      const [entitlement] = await sql<{ customer_id: string }[]>`
        SELECT customer_id FROM access_entitlements WHERE purchase_id = ${purchase!.id}`;
      assert.equal(entitlement?.customer_id, kept!.id);

      const [shared] = await sql<{ count: number }[]>`
        SELECT count(*)::int AS count FROM customers WHERE normalized_email = ${sharedEmail}`;
      assert.equal(shared?.count, 2);

      throw ROLLBACK;
    }),
    (error) => error === ROLLBACK,
  );
});
