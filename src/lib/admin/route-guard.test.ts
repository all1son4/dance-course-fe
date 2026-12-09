import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { readAdminWrite, refuseAdminAction, refuseAdminRead } from "./route-guard";
import { ADMIN_SESSION_COOKIE_NAME, createAdminSessionCookieValue } from "./session";

const ENV_KEYS = [
  "ADMIN_PASSWORD",
  "UPSTASH_RATE_LIMIT_ENFORCE_ADMIN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

const withEnv = async (
  values: Partial<Record<(typeof ENV_KEYS)[number], string>>,
  run: () => Promise<void>,
) => {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) {
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key];
    }
    await run();
  } finally {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
};

const adminRequest = ({
  body = "{}",
  contentType = "application/json",
  method = "POST",
  origin = "https://example.test",
  signedIn = true,
}: {
  body?: string | null;
  contentType?: string;
  method?: string;
  origin?: string;
  signedIn?: boolean;
} = {}) =>
  new Request("https://example.test/admin/api/anything", {
    body: method === "GET" ? null : body,
    headers: {
      "Content-Type": contentType,
      Origin: origin,
      ...(signedIn
        ? { Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${createAdminSessionCookieValue()}` }
        : {}),
    },
    method,
  });

const limit = () => ({ keyPrefix: `test:${randomUUID()}`, limit: 2 });

const errorCode = async (response: Response | null | undefined) => ({
  errorCode: ((await response?.json()) as { errorCode?: string } | undefined)?.errorCode,
  status: response?.status,
});

test("every gate answers 401 before anything else without the admin session", async () => {
  await withEnv({ ADMIN_PASSWORD: "test-password" }, async () => {
    const foreign = { origin: "https://evil.test", signedIn: false };
    const expected = { errorCode: "unauthorized", status: 401 };

    assert.deepEqual(
      await errorCode(await refuseAdminRead(adminRequest({ ...foreign, method: "GET" }))),
      expected,
    );
    assert.deepEqual(
      await errorCode(await refuseAdminAction(adminRequest(foreign), limit())),
      expected,
    );
    const write = await readAdminWrite(adminRequest(foreign), {
      ...limit(),
      maxBodyBytes: 1024,
    });
    assert.deepEqual(await errorCode(write.response), expected);
  });
});

test("a change refuses a foreign origin, a wrong type, a big body and a body that is not an object", async () => {
  await withEnv({ ADMIN_PASSWORD: "test-password" }, async () => {
    const refusal = async (request: Request) =>
      errorCode(
        (await readAdminWrite(request, { ...limit(), maxBodyBytes: 64 })).response,
      );

    assert.deepEqual(await refusal(adminRequest({ origin: "https://evil.test" })), {
      errorCode: "invalid_origin",
      status: 403,
    });
    assert.deepEqual(await refusal(adminRequest({ contentType: "text/plain" })), {
      errorCode: "unsupported_media_type",
      status: 415,
    });
    assert.deepEqual(
      await refusal(adminRequest({ body: JSON.stringify("x".repeat(80)) })),
      {
        errorCode: "payload_too_large",
        status: 413,
      },
    );
    for (const body of ["not json", "null", "42"]) {
      assert.deepEqual(await refusal(adminRequest({ body })), {
        errorCode: "invalid_request_body",
        status: 400,
      });
    }
    assert.deepEqual(
      await errorCode(
        await refuseAdminAction(adminRequest({ origin: "https://evil.test" }), limit()),
      ),
      { errorCode: "invalid_origin", status: 403 },
    );
  });
});

test("a signed-in change gets its body; the route's own limit then answers 429", async () => {
  await withEnv({ ADMIN_PASSWORD: "test-password" }, async () => {
    const options = { ...limit(), maxBodyBytes: 1024 };
    const request = () => adminRequest({ body: JSON.stringify({ action: "go" }) });

    assert.deepEqual(
      (await readAdminWrite<{ action: string }>(request(), options)).body,
      {
        action: "go",
      },
    );
    await readAdminWrite(request(), options);
    const limited = await readAdminWrite(request(), options);
    assert.equal(limited.response?.status, 429);
  });
});

test("without the shared limiter a change is refused, a read falls back to the instance's own", async () => {
  await withEnv(
    { ADMIN_PASSWORD: "test-password", UPSTASH_RATE_LIMIT_ENFORCE_ADMIN: "1" },
    async () => {
      assert.deepEqual(
        await errorCode(await refuseAdminAction(adminRequest(), limit())),
        {
          errorCode: "rate_limit_unavailable",
          status: 503,
        },
      );
      assert.equal(await refuseAdminRead(adminRequest({ method: "GET" }), limit()), null);
      assert.equal(await refuseAdminRead(adminRequest({ method: "GET" })), null);
    },
  );
});
