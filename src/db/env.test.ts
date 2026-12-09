import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { requireScopedDatabaseSelection } from "./env";

const DATABASE_VARIABLES = Object.keys(process.env).filter(
  (name) =>
    /(DATABASE|POSTGRES)/u.test(name) || name === "DB_ENV" || name === "VERCEL_ENV",
);

/** Only the given variables exist for the duration of the test. */
const withEnv = (t: TestContext, values: Record<string, string>) => {
  const saved = Object.fromEntries(
    [...DATABASE_VARIABLES, ...Object.keys(values)].map((name) => [
      name,
      process.env[name],
    ]),
  );
  for (const name of DATABASE_VARIABLES) delete process.env[name];
  Object.assign(process.env, values);
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
};

test("a writing script refuses a bare DATABASE_URL", (t) => {
  withEnv(t, { DATABASE_ENV: "production", DATABASE_URL: "postgres://x/prod" });

  assert.throws(
    () => requireScopedDatabaseSelection("pooled", "The test script"),
    /PROD database variable.*found DATABASE_URL/u,
  );
});

test("a writing script refuses the other environment's variable", (t) => {
  withEnv(t, {
    DATABASE_ENV: "development",
    DATABASE_URL: "postgres://x/prod",
  });

  assert.throws(
    () => requireScopedDatabaseSelection("pooled", "The test script"),
    /DEV/u,
  );
});

test("a scoped variable for the named environment is accepted", (t) => {
  withEnv(t, {
    DATABASE_ENV: "development",
    DATABASE_DEV_DATABASE_URL: "postgres://x/dev",
  });

  assert.equal(
    requireScopedDatabaseSelection("pooled", "The test script").variableName,
    "DATABASE_DEV_DATABASE_URL",
  );
});
