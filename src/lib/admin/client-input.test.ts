import assert from "node:assert/strict";
import test from "node:test";

import {
  parseClientContacts,
  parseClientKeepReason,
  parseClientMarkLabel,
  parseClientNote,
} from "./client-input";

test("contacts are read the way the sign-up form reads them", () => {
  assert.deepEqual(
    parseClientContacts({
      country: "pl",
      email: " Anna.K@Example.com ",
      fullName: "  Anna   Kowalska ",
      instagram: "https://www.instagram.com/ania.k.dance/",
      telegram: "t.me/ania_kw",
    }),
    {
      contacts: {
        country: "PL",
        email: "anna.k@example.com",
        fullName: "Anna Kowalska",
        instagram: "ania.k.dance",
        telegram: "@ania_kw",
      },
      errors: {},
    },
  );
});

test("an empty field is null, a broken one is named", () => {
  assert.deepEqual(parseClientContacts({ fullName: "Anna", telegram: "@" }).contacts, {
    country: null,
    email: null,
    fullName: "Anna",
    instagram: null,
    telegram: null,
  });
  assert.deepEqual(
    parseClientContacts({ country: "Poland", email: "anna@", fullName: " " }).errors,
    { country: "invalid", email: "invalid", fullName: "required" },
  );
});

test("note, mark name and keep reason have their limits", () => {
  assert.equal(parseClientNote("  "), null);
  assert.equal(parseClientNote("Ждёт интенсив  \n"), "Ждёт интенсив");
  assert.equal(parseClientNote("x".repeat(4001)), undefined);
  assert.equal(parseClientMarkLabel("  Ждёт   офлайн "), "Ждёт офлайн");
  assert.equal(parseClientMarkLabel("x".repeat(41)), null);
  assert.equal(parseClientKeepReason(" "), null);
  assert.equal(parseClientKeepReason("Ждёт офлайн весной"), "Ждёт офлайн весной");
});
