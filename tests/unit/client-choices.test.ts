import assert from "node:assert/strict";
import test from "node:test";

import {
  choiceKey,
  isNetworkHandle,
  parseClientContacts,
} from "@/lib/admin/client-input";

/*
 * What the client card counts as a handle (owner 2026-12-14): old invitations kept
 * Anna's «Для кого» label in the Telegram field and early payments a name or an
 * address; those are never shown with «@», linked or offered as a handle.
 */

test("a name, an address or a label is not a Telegram handle", () => {
  for (const value of [
    "Aleksandra Urbańczyk",
    "Анна Смирнова",
    "anna@example.test",
    "Аня",
    "@",
    "",
    "  ",
    null,
    "anna k",
  ]) {
    assert.equal(isNetworkHandle("telegram", value), false, String(value));
  }
  for (const value of ["@aleksqueens", "aleksqueens", "  @Anna_K1 ", "t.me/anna_k"]) {
    assert.equal(isNetworkHandle("telegram", value), true, value);
  }
});

test("a name is not an Instagram handle either, though the checkout drops its spaces", () => {
  assert.equal(isNetworkHandle("instagram", "Anna Kowalska"), false);
  assert.equal(isNetworkHandle("instagram", "anna.kowalska"), true);
  assert.equal(isNetworkHandle("instagram", "@Anna_K"), true);
  assert.equal(isNetworkHandle("instagram", "anna..k"), false);
});

test("values compare without «@», blanks and letter case", () => {
  assert.equal(choiceKey(" @AleksQueens "), "aleksqueens");
  assert.equal(choiceKey("PL"), "pl");
});

test("taking a name as a Telegram handle is refused by field, so the reason can be named", () => {
  const { errors } = parseClientContacts({
    fullName: "x",
    telegram: "Aleksandra Urbańczyk",
  });
  assert.equal(errors.telegram, "invalid");
});
