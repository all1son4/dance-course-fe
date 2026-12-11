import assert from "node:assert/strict";
import test from "node:test";

import { erasableFrom } from "./person-access";
import { parsePersonKey, personConfirmationText } from "./person-key";

test("a person's key is an email or one record, anything else is nobody", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.deepEqual(parsePersonKey("email: Anna@Example.test "), {
    email: "anna@example.test",
    kind: "email",
  });
  assert.deepEqual(parsePersonKey(`purchase:${id}`), { id, kind: "purchase" });
  assert.deepEqual(parsePersonKey(`answer:${id}`), { id, kind: "answer" });
  for (const value of [
    "email:",
    "email:nobody",
    "purchase:1",
    "customer:x",
    "",
    null,
    {},
  ]) {
    assert.equal(parsePersonKey(value), null);
  }
});

test("the confirmation is the email, else the name, else a plain word", () => {
  assert.equal(
    personConfirmationText({ emails: ["a@b.test"], names: ["Anna"] }),
    "a@b.test",
  );
  assert.equal(personConfirmationText({ emails: [], names: ["Anna"] }), "Anna");
  assert.equal(personConfirmationText({ emails: [], names: [] }), "стереть");
});

test("the day to erase comes two days after the last access, or a week after a payment", () => {
  const access = (endsAtIso: string | null, blocks = true) => ({
    blocks,
    endsAtIso,
    title: "x",
  });
  const from = (
    accesses: ReturnType<typeof access>[],
    recentPaymentUntil: string | null = null,
  ) => erasableFrom({ accesses, recentPaymentUntil });

  assert.equal(from([]), null);
  assert.equal(
    from([access("2027-01-01T00:00:00.000Z"), access("2027-02-01T00:00:00.000Z")]),
    "2027-02-03T00:00:00.000Z",
  );
  assert.equal(
    from([access("2027-01-01T00:00:00.000Z")], "2027-03-01T00:00:00.000Z"),
    "2027-03-01T00:00:00.000Z",
  );
  // A lifetime access has no end to wait for; a running cohort's end is not known yet.
  assert.equal(
    from([access(null, false)], "2027-03-01T00:00:00.000Z"),
    "2027-03-01T00:00:00.000Z",
  );
  assert.equal(from([access(null)], "2027-03-01T00:00:00.000Z"), null);
});
