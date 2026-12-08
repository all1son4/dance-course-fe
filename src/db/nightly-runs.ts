import { desc, eq, lt } from "drizzle-orm";

import { DAY_MS } from "@/lib/time";

import { getDatabase } from "./client";
import { OPERATIONAL_EVENTS_RETENTION_DAYS } from "./operational-events";
import { nightlyRuns } from "./schema";

export type NightlyRun = typeof nightlyRuns.$inferSelect;

export type NightlyRunOutcome = {
  failedSteps: string[];
  revokeFailures: number;
};

/** Marks the start; the id finishes the same row. */
export async function startNightlyRun(startedAt: Date): Promise<string> {
  const [row] = await getDatabase()
    .insert(nightlyRuns)
    .values({ startedAt })
    .returning({ id: nightlyRuns.id });

  return row!.id;
}

export async function finishNightlyRun(
  id: string,
  { failedSteps, revokeFailures }: NightlyRunOutcome,
  finishedAt = new Date(),
): Promise<void> {
  await getDatabase()
    .update(nightlyRuns)
    .set({
      failedSteps,
      finishedAt,
      ok: failedSteps.length === 0 && revokeFailures === 0,
      revokeFailures,
    })
    .where(eq(nightlyRuns.id, id));
}

/** The newest run, and the newest one that finished cleanly, for the admin pulse. */
export async function readLatestNightlyRuns(): Promise<{
  latest: NightlyRun | null;
  latestOk: NightlyRun | null;
}> {
  const database = getDatabase();
  // One after the other: parallel reads open a connection each (see connection-watch).
  const [latest] = await database
    .select()
    .from(nightlyRuns)
    .orderBy(desc(nightlyRuns.startedAt))
    .limit(1);
  const [latestOk] = await database
    .select()
    .from(nightlyRuns)
    .where(eq(nightlyRuns.ok, true))
    .orderBy(desc(nightlyRuns.startedAt))
    .limit(1);

  return { latest: latest ?? null, latestOk: latestOk ?? null };
}

/** Kept as long as the event log. */
export async function deleteOldNightlyRuns(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - OPERATIONAL_EVENTS_RETENTION_DAYS * DAY_MS);
  const deleted = await getDatabase()
    .delete(nightlyRuns)
    .where(lt(nightlyRuns.startedAt, before))
    .returning({ id: nightlyRuns.id });

  return deleted.length;
}
