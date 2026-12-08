import assert from "node:assert/strict";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import {
  deleteOldNightlyRuns,
  finishNightlyRun,
  readLatestNightlyRuns,
  startNightlyRun,
} from "@/db/nightly-runs";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const applicationClient = getDatabaseClient();
const client = postgres(databaseUrl, { max: 1, prepare: false });
// Far in the future, so no other file's rows are newer than these.
const BASE = new Date("2099-01-10T03:00:00.000Z").getTime();
const DAY = 24 * 3_600_000;

after(async () => {
  await client`DELETE FROM nightly_runs WHERE started_at >= ${new Date(BASE - 200 * DAY)}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

test("a run is open until finished, and its outcome decides ok", async () => {
  const cleanId = await startNightlyRun(new Date(BASE));
  await finishNightlyRun(cleanId, { failedSteps: [], revokeFailures: 0 });
  const failedId = await startNightlyRun(new Date(BASE + DAY));

  let { latest, latestOk } = await readLatestNightlyRuns();
  assert.equal(latest?.id, failedId);
  assert.equal(latest?.finishedAt, null);
  assert.equal(latest?.ok, null);
  assert.equal(latestOk?.id, cleanId);

  await finishNightlyRun(failedId, {
    failedSteps: ["monthly_report"],
    revokeFailures: 1,
  });
  ({ latest, latestOk } = await readLatestNightlyRuns());
  assert.equal(latest?.ok, false);
  assert.deepEqual(latest?.failedSteps, ["monthly_report"]);
  assert.equal(latest?.revokeFailures, 1);
  assert.equal(latestOk?.id, cleanId);
});

test("marks older than the event log's retention are deleted", async () => {
  const oldId = await startNightlyRun(new Date(BASE - 120 * DAY));
  const recentId = await startNightlyRun(new Date(BASE - 10 * DAY));

  await deleteOldNightlyRuns(new Date(BASE));

  const rows = await client<{ id: string }[]>`
    SELECT id FROM nightly_runs WHERE id IN ${client([oldId, recentId])}`;
  assert.deepEqual(
    rows.map((row) => row.id),
    [recentId],
  );
});

test("a finished run must say whether it was ok", async () => {
  await assert.rejects(
    client`INSERT INTO nightly_runs (started_at, finished_at) VALUES (now(), now())`,
    /nightly_runs_finished_check/u,
  );
});
