import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, type TestContext } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import { countOutstandingPolishTerminalSales } from "@/db/polish-terminal-sales";
import { enqueueOutboxJob } from "@/db/transactional-outbox";

import { installJsonFetchFixture } from "../fixtures/providers";
import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;
process.env.TELEGRAM_ALERT_BOT_TOKEN = "123456:polish-terminal-fixture";
process.env.TELEGRAM_ALERT_CHAT_ID = "-1009990001";

const client = postgres(databaseUrl, { max: 8, prepare: false });
const applicationClient = getDatabaseClient();
const createdPurchases: string[] = [];

after(async () => {
  await client`DELETE FROM purchase_side_effects WHERE kind = 'polish_terminal_reminder' AND deduplication_key LIKE 'polish_terminal_reminder:209%'`;
  if (createdPurchases.length)
    await client`DELETE FROM purchases WHERE id IN ${client(createdPurchases)}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const getBusinessOutbox = () => import("@/lib/business-operation-outbox");

const createUnmarkedPolishSale = async (soldAt: string) => {
  const [purchase] = await client<{ id: string }[]>`
    INSERT INTO purchases (
      payment_intent_id, customer_country_snapshot, amount_minor, currency,
      stripe_status, outcome, source, succeeded_at, first_seen_at, created_at, updated_at
    ) VALUES (
      ${`pi_terminal_reminder_${randomUUID()}`}, 'PL', 2500, 'pln',
      'succeeded', 'succeeded', 'stripe', ${soldAt}, ${soldAt}, ${soldAt}, ${soldAt}
    ) RETURNING id
  `;
  assert.ok(purchase);
  createdPurchases.push(purchase.id);
};

const listReminderJobs = (monthValue: string) =>
  client<{ deduplication_key: string; status: string }[]>`
    SELECT deduplication_key, status FROM purchase_side_effects
    WHERE kind = 'polish_terminal_reminder'
      AND deduplication_key LIKE ${`polish_terminal_reminder:${monthValue}%`}
    ORDER BY deduplication_key
  `.then((rows) => rows.map((row) => [row.deduplication_key, row.status]));

/** The cron's 03:00 UTC run: 04:00 or 05:00 in Warsaw. */
const atNight = (context: TestContext, isoTime: string) => {
  context.mock.timers.setTime(Date.parse(isoTime));
  return new Date();
};

test("queues one silent reminder a night while the month has unmarked Polish sales", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  await createUnmarkedPolishSale("2093-09-10T10:00:00.000Z");
  const { enqueueDuePolishTerminalReminder, processBusinessOperationOutboxJob } =
    await getBusinessOutbox();

  const firstNight = atNight(t, "2093-09-25T03:00:00.000Z");
  const sameNight = await Promise.all([
    enqueueDuePolishTerminalReminder(firstNight),
    enqueueDuePolishTerminalReminder(firstNight),
  ]);
  assert.deepEqual(sameNight.map((result) => result?.status).sort(), [
    "duplicate",
    "enqueued",
  ]);
  assert.deepEqual(await listReminderJobs("2093-09"), [
    ["polish_terminal_reminder:2093-09:2093-09-25", "pending"],
  ]);

  const calls = installJsonFetchFixture(t, [
    { body: { ok: true, result: { message_id: 101 } } },
    { body: { ok: true, result: { message_id: 102 } } },
  ]);
  const delivered = await processBusinessOperationOutboxJob(
    "polish_terminal_reminder:2093-09:2093-09-25",
  );
  assert.equal(delivered.status, "sent");
  assert.equal(calls.length, 1);
  const [firstCall] = calls;
  assert.ok(firstCall);
  assert.match(firstCall.url, /\/sendMessage$/u);
  const message = JSON.parse(firstCall.body);
  assert.equal(message.disable_notification, true);
  assert.equal(message.chat_id, "-1009990001");
  assert.match(message.text, /не внесено в терминал: <b>1<\/b>/u);

  const nextNight = atNight(t, "2093-09-26T03:00:00.000Z");
  assert.deepEqual(await enqueueDuePolishTerminalReminder(nextNight), {
    outstandingCount: 1,
    status: "enqueued",
  });
  assert.equal(
    (
      await processBusinessOperationOutboxJob(
        "polish_terminal_reminder:2093-09:2093-09-26",
      )
    ).status,
    "sent",
  );
  assert.equal(calls.length, 2);
  const secondCall = calls[1];
  assert.ok(secondCall);
  assert.equal(JSON.parse(secondCall.body).disable_notification, true);
  assert.deepEqual(await listReminderJobs("2093-09"), [
    ["polish_terminal_reminder:2093-09:2093-09-25", "sent"],
    ["polish_terminal_reminder:2093-09:2093-09-26", "sent"],
  ]);
});

test("queues nothing before the window, at zero, or for last month once it has ended", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  await createUnmarkedPolishSale("2094-09-10T10:00:00.000Z");
  const { enqueueDuePolishTerminalReminder } = await getBusinessOutbox();

  // 30 September: the window opens on the 23rd.
  assert.equal(
    await enqueueDuePolishTerminalReminder(atNight(t, "2094-09-22T03:00:00.000Z")),
    null,
  );
  // November has no Polish sales at all.
  assert.deepEqual(
    await enqueueDuePolishTerminalReminder(atNight(t, "2094-11-25T03:00:00.000Z")),
    { outstandingCount: 0, status: "empty" },
  );
  // September still has its unmarked sale, but October has begun.
  assert.equal(await countOutstandingPolishTerminalSales("2094-09"), 1);
  assert.equal(
    await enqueueDuePolishTerminalReminder(atNight(t, "2094-10-01T03:00:00.000Z")),
    null,
  );
  assert.deepEqual(await listReminderJobs("2094-"), []);
});

test("skips a job delivered on a later night than the one it was queued for", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  await createUnmarkedPolishSale("2095-09-05T10:00:00.000Z");
  const { enqueueDuePolishTerminalReminder, processBusinessOperationOutboxJob } =
    await getBusinessOutbox();
  const calls = installJsonFetchFixture(t, [
    { body: { ok: true, result: { message_id: 201 } } },
  ]);

  // Night 27 never delivers; night 28 runs both jobs and sends only its own.
  await enqueueDuePolishTerminalReminder(atNight(t, "2095-09-27T03:00:00.000Z"));
  await enqueueDuePolishTerminalReminder(atNight(t, "2095-09-28T03:00:00.000Z"));
  assert.equal(
    (
      await processBusinessOperationOutboxJob(
        "polish_terminal_reminder:2095-09:2095-09-27",
      )
    ).status,
    "skipped",
  );
  assert.equal(
    (
      await processBusinessOperationOutboxJob(
        "polish_terminal_reminder:2095-09:2095-09-28",
      )
    ).status,
    "sent",
  );
  assert.equal(calls.length, 1);

  // The month's last night never delivers; on 1 October it stays quiet.
  await enqueueDuePolishTerminalReminder(atNight(t, "2095-09-30T03:00:00.000Z"));
  atNight(t, "2095-10-01T03:00:00.000Z");
  assert.equal(
    (
      await processBusinessOperationOutboxJob(
        "polish_terminal_reminder:2095-09:2095-09-30",
      )
    ).status,
    "skipped",
  );

  // A job queued under the old one-a-month key carries no night.
  await enqueueOutboxJob({
    deduplicationKey: "polish_terminal_reminder:2095-10",
    kind: "polish_terminal_reminder",
    payload: { monthValue: "2095-10" },
    provider: "telegram",
    recipient: "-1009990001",
  });
  assert.equal(
    (await processBusinessOperationOutboxJob("polish_terminal_reminder:2095-10")).status,
    "skipped",
  );
  assert.equal(calls.length, 1);
});
