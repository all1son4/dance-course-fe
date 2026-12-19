import assert from "node:assert/strict";
import test from "node:test";

import { clientCardHref, readAdminDeepLink } from "./admin-deep-link";

const ID = "51315cb5-5c62-4107-be19-2010d4945d2e";
const read = (query: string) => readAdminDeepLink(new URLSearchParams(query));

test("a client card address carries only a client record's id", () => {
  assert.equal(clientCardHref(`customer:${ID}`), `?view=clients&client=customer:${ID}`);
  assert.equal(clientCardHref("email:anna@example.com"), "?view=clients");
  assert.equal(clientCardHref("purchase:42"), "?view=clients");
});

test("the card address reads back, anything else opens the list", () => {
  assert.deepEqual(read(`view=clients&client=customer:${ID}`), {
    client: `customer:${ID}`,
    purchasesSearch: "",
    view: "clients",
  });
  assert.equal(read("view=clients&client=email:anna@example.com").client, "");
  assert.equal(read("view=clients&client=customer:1").client, "");
  assert.equal(read("view=nowhere").view, "");
});
