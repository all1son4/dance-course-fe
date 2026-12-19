import assert from "node:assert/strict";
import test from "node:test";

import { cardInHistory, clientCardHref, readAdminDeepLink } from "./admin-deep-link";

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

test("the open card comes from the history entry first, then from a link's address", () => {
  const at = (state: unknown, search: string) => {
    (globalThis as { window?: unknown }).window = {
      history: { state },
      location: { search },
    };
    try {
      return cardInHistory();
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  };
  assert.equal(
    at({ clientCard: "email:anna@example.com" }, ""),
    "email:anna@example.com",
  );
  assert.equal(
    at({ __NA: true }, `?view=clients&client=customer:${ID}`),
    `customer:${ID}`,
  );
  assert.equal(at(null, "?view=clients&client=email:anna@example.com"), "");
  assert.equal(at(null, "?view=clients"), "");
});
