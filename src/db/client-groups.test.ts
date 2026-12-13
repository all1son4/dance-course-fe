import assert from "node:assert/strict";
import test from "node:test";

import { buildClientGroups } from "./client-groups";

test("a person is the top record and everyone under it, however deep", () => {
  const groups = buildClientGroups([
    { email: "top@example.test", id: "top", mergedIntoId: null },
    { email: "middle@example.test", id: "middle", mergedIntoId: "top" },
    { email: null, id: "leaf", mergedIntoId: "middle" },
    { email: "alone@example.test", id: "alone", mergedIntoId: null },
  ]);
  assert.equal(groups.rootOf("leaf"), "top");
  assert.deepEqual(groups.membersOf("leaf"), ["top", "middle", "leaf"]);
  assert.deepEqual(groups.emailsOf("middle"), [
    "top@example.test",
    "middle@example.test",
  ]);
  assert.deepEqual(groups.membersOf("alone"), ["alone"]);
});

test("an unknown id is a person of its own, and a broken loop still ends", () => {
  const groups = buildClientGroups([
    { email: null, id: "a", mergedIntoId: "b" },
    { email: null, id: "b", mergedIntoId: "a" },
  ]);
  assert.deepEqual(groups.membersOf("ghost"), ["ghost"]);
  assert.ok(["a", "b"].includes(groups.rootOf("a")));
});
