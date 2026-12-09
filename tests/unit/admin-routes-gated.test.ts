import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

/*
 * Every handler under /admin/api refuses a request without the admin session,
 * before it reads a body or touches the database. A new route that forgets the
 * gate fails here.
 */

const ADMIN_API_DIR = path.join(process.cwd(), "src/app/admin/api");
const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;
// The preview opens the form on the site, so a stranger is sent to the sign-in page.
const REDIRECTS_TO_SIGN_IN = new Set(["signup-forms/[formId]/preview/route.ts"]);

const routeFiles = (readdirSync(ADMIN_API_DIR, { recursive: true }) as string[])
  .filter((file) => file.endsWith(`${path.sep}route.ts`) || file === "route.ts")
  .sort();

test("the admin API has routes to check", () => {
  assert.ok(routeFiles.length >= 30, `found ${routeFiles.length}`);
});

for (const file of routeFiles) {
  test(`${file}: every handler answers 401 without the admin session`, async () => {
    const previousPassword = process.env.ADMIN_PASSWORD;
    process.env.ADMIN_PASSWORD = "test-password";
    try {
      const routeModule = (await import(
        pathToFileURL(path.join(ADMIN_API_DIR, file)).href
      )) as Record<string, unknown>;
      const handlers = METHODS.filter(
        (method) => typeof routeModule[method] === "function",
      );
      assert.ok(handlers.length > 0, "no handlers");

      for (const method of handlers) {
        const handler = routeModule[method] as (
          request: Request,
          context: { params: Promise<Record<string, string>> },
        ) => Promise<Response>;
        const response = await handler(
          new Request("https://example.test/admin/api/x", {
            body: method === "GET" ? null : "{}",
            headers: {
              "Content-Type": "application/json",
              Origin: "https://example.test",
            },
            method,
          }),
          {
            params: Promise.resolve({
              answerId: "x",
              formId: "x",
              markId: "x",
              questionId: "x",
            }),
          },
        );

        if (REDIRECTS_TO_SIGN_IN.has(file.split(path.sep).join("/"))) {
          assert.ok([303, 307].includes(response.status), `${method} ${response.status}`);
        } else {
          assert.equal(response.status, 401, method);
        }
      }
    } finally {
      if (previousPassword === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = previousPassword;
    }
  });
}
