import assert from "node:assert/strict";
import test from "node:test";

import { getOnlineGroupIdentityReuseLookup } from "@/lib/telegram/identity-reuse-policy";

test("preserves Online Group lookup precedence and email fallback", () => {
  assert.deepEqual(
    getOnlineGroupIdentityReuseLookup({
      customerEmailSnapshot: "buyer@example.com",
      customerId: "customer-id",
    }),
    {
      kind: "customer_id",
      value: "customer-id",
    },
  );
  assert.deepEqual(
    getOnlineGroupIdentityReuseLookup({
      customerEmailSnapshot: "buyer@example.com",
      customerId: null,
    }),
    {
      kind: "email_snapshot",
      value: "buyer@example.com",
    },
  );
  assert.equal(
    getOnlineGroupIdentityReuseLookup({
      customerEmailSnapshot: null,
      customerId: null,
    }),
    null,
  );
});
