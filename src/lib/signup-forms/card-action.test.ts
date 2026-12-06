import assert from "node:assert/strict";
import test from "node:test";

import {
  resolveOfflineCardAction,
  resolveProductCardAction,
  toPublicSignupLinks,
} from "./card-action";

const links = toPublicSignupLinks([
  { place: null, productExternalId: "prd_og", slug: "online-group-4", state: "open" },
  { place: "impro-room", productExternalId: null, slug: "impro-room", state: "closed" },
  {
    place: "offline-beginners",
    productExternalId: null,
    slug: "beginners",
    state: "full",
  },
  { place: null, productExternalId: "prd_draft", slug: "draft-form", state: "draft" },
]);

test("only published forms become links, each with its round's state", () => {
  assert.deepEqual(links.byProduct, {
    prd_og: { href: "/signup/online-group-4", state: "open" },
  });
  assert.deepEqual(links.byPlace, {
    "impro-room": { href: "/signup/impro-room", state: "closed" },
    "offline-beginners": { href: "/signup/beginners", state: "full" },
  });
});

test("a product card buys while sales are open, signs up when they close", () => {
  const signup = links.byProduct.prd_og;
  assert.deepEqual(resolveProductCardAction({ saleState: "open", signup }), {
    kind: "buy",
  });
  assert.deepEqual(
    resolveProductCardAction({ offerId: "off_plus", saleState: "closed", signup }),
    {
      href: "/signup/online-group-4?offer=off_plus",
      kind: "signup",
    },
  );
  assert.deepEqual(resolveProductCardAction({ saleState: "unavailable", signup }), {
    href: "/signup/online-group-4",
    kind: "signup",
  });
  assert.deepEqual(
    resolveProductCardAction({
      saleState: "closed",
      signup: { ...signup!, state: "full" },
    }),
    { kind: "none" },
  );
  assert.deepEqual(resolveProductCardAction({ saleState: "closed", signup: undefined }), {
    kind: "none",
  });
});

test("an offline card follows its form, else keeps its old link", () => {
  assert.deepEqual(resolveOfflineCardAction({ links, place: "impro-room" }), {
    kind: "signup-closed",
  });
  assert.deepEqual(resolveOfflineCardAction({ links, place: "offline-beginners" }), {
    kind: "signup-full",
  });
  const open = toPublicSignupLinks([
    { place: "impro-room", productExternalId: null, slug: "impro-room", state: "open" },
  ]);
  assert.deepEqual(
    resolveOfflineCardAction({
      fallbackHref: "https://forms.gle/x",
      links: open,
      place: "impro-room",
    }),
    { href: "/signup/impro-room", kind: "signup" },
  );
  const none = toPublicSignupLinks([]);
  assert.deepEqual(
    resolveOfflineCardAction({
      fallbackHref: "https://forms.gle/x",
      links: none,
      place: "offline-beginners",
    }),
    { href: "https://forms.gle/x", kind: "link" },
  );
  assert.deepEqual(resolveOfflineCardAction({ links: none, place: "impro-room" }), {
    kind: "none",
  });
});

test("when the forms cannot be read, no sign-up button at all", () => {
  assert.deepEqual(
    resolveOfflineCardAction({
      fallbackHref: "https://forms.gle/x",
      links: { available: false, byPlace: {}, byProduct: {} },
      place: "offline-beginners",
    }),
    { kind: "none" },
  );
});
