import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { backfillClientBase } from "./client-base-backfill";
import { getDatabaseEnvSelection, getRequiredDatabaseUrlFromEnv } from "./env";
import { loadDatabaseEnvConfig } from "./load-env";
import * as schema from "./schema";

/**
 * Usage: DATABASE_ENV=production tsx src/db/run-client-base-backfill.ts [--write]
 * Prints counts of what would change and keeps nothing. Add --write to keep it.
 */
async function main(): Promise<void> {
  const dbEnv = process.env.DATABASE_ENV;
  if (dbEnv !== "development" && dbEnv !== "production") {
    throw new Error("client_base_backfill_explicit_database_env_required");
  }
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--write")) {
    throw new Error("client_base_backfill_usage: [--write]");
  }
  const write = args.includes("--write");

  loadDatabaseEnvConfig();
  const selection = getDatabaseEnvSelection("unpooled");
  const expectedScope = dbEnv === "development" ? "DEV" : "PROD";
  // The scoped variable proves which database is meant; a bare DATABASE_URL does not.
  if (
    selection.variableName === null ||
    !selection.variableName.split("_").includes(expectedScope)
  ) {
    throw new Error("client_base_backfill_scoped_connection_required");
  }

  const client = postgres(
    getRequiredDatabaseUrlFromEnv({ kind: "unpooled", purpose: "Client base backfill" }),
    { connect_timeout: 20, max: 1, prepare: false },
  );
  try {
    const report = await backfillClientBase(drizzle(client, { schema }), { write });
    process.stdout.write(
      `${JSON.stringify({ database: selection, report, written: write }, null, 2)}\n`,
    );
  } finally {
    await client.end({ timeout: 5 });
  }
}

void main().catch((error: unknown) => {
  // Our own codes are safe to print; driver errors can carry URLs or credentials.
  const message = error instanceof Error ? error.message : "";
  console.error(
    /^client_base_backfill_/u.test(message)
      ? message
      : "client_base_backfill_failed; verify DATABASE_ENV, the scoped connection and the schema",
  );
  process.exitCode = 1;
});
