import assert from "node:assert/strict";
import test from "node:test";

import { findSections, splitByWords } from "./admin-search";

const labels = (query: string) => findSections(query).map((section) => section.label);

test("a section is found by the beginning of its name or of another word for it", () => {
  assert.deepEqual(labels("клие"), ["Клиенты"]);
  assert.deepEqual(labels("Анкеты"), ["Формы записи"]);
  assert.deepEqual(labels("online gr"), ["Online Group"]);
  // Not by the middle of a word, not by one letter, and never more than two.
  assert.deepEqual(labels("енты"), []);
  assert.deepEqual(labels("к"), []);
  assert.equal(labels("по").length <= 2, true);
});

test("the typed words are cut out of a found text whatever their case and order", () => {
  assert.deepEqual(splitByWords("Мария Ковальска", "коваль мар"), [
    "",
    "Мар",
    "ия ",
    "Коваль",
    "ска",
  ]);
  assert.deepEqual(splitByWords("maria.dance", "@maria.dance"), ["", "maria.dance", ""]);
  // A dot is a dot, not any letter.
  assert.deepEqual(splitByWords("maria", "m.r"), ["maria"]);
  assert.deepEqual(splitByWords("Мария", " "), ["Мария"]);
});
