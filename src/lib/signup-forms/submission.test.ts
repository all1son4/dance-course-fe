import assert from "node:assert/strict";
import test from "node:test";

import {
  getSignupRoundState,
  pickLocalizedText,
  type SignupRoundSnapshot,
} from "./form-state";
import { type SignupFormRules, validateSignupAnswer } from "./submission";

const rules = (overrides: Partial<SignupFormRules> = {}): SignupFormRules => ({
  asksCountry: false,
  asksTelegram: false,
  offerIds: [],
  questions: [],
  ...overrides,
});

const base = {
  email: "Maria@Example.com ",
  fullName: "  Maria   K ",
  instagram: "@Maria.K",
};

test("the standard fields are normalised the way checkout does it", () => {
  const result = validateSignupAnswer(base, rules());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.fullName, "Maria K");
  assert.equal(result.value.email, "Maria@Example.com");
  assert.equal(result.value.normalizedEmail, "maria@example.com");
  assert.equal(result.value.instagram, "maria.k");
});

test("a pasted Instagram profile link becomes the handle", () => {
  const result = validateSignupAnswer(
    { ...base, instagram: "https://www.instagram.com/anna.strok_dance/?igsh=x" },
    rules(),
  );
  assert.equal(result.ok && result.value.instagram, "anna.strok_dance");
});

test("missing and malformed standard fields are reported by code", () => {
  const result = validateSignupAnswer(
    { email: "not-an-email", instagram: "bad name!" },
    rules(),
  );
  assert.deepEqual(result, {
    errors: { email: "invalid", fullName: "required", instagram: "invalid" },
    ok: false,
  });
});

test("a pasted t.me link becomes the Telegram handle", () => {
  for (const pasted of ["https://t.me/anna_strok", "t.me/anna_strok", "@anna_strok"]) {
    const result = validateSignupAnswer(
      { ...base, telegram: pasted },
      rules({ asksTelegram: true }),
    );
    assert.equal(result.ok && result.value.telegram, "@anna_strok", pasted);
  }
});

test("a Telegram handle with a character it cannot have is pointed at, not rewritten", () => {
  for (const typed of ["anna.k", "@анна", "anna k"]) {
    const result = validateSignupAnswer(
      { ...base, telegram: typed },
      rules({ asksTelegram: true }),
    );
    assert.deepEqual(!result.ok && result.errors, { telegram: "invalid" }, typed);
  }
});

test("a choice answer holds only the chosen codes", () => {
  const questions: SignupFormRules["questions"] = [
    {
      id: "likes",
      isRequired: false,
      kind: "multi_choice",
      label: "Likes",
      options: [{ code: "x", label: "X" }],
    },
  ];
  for (const raw of [["x", null], ["x", 5], "x", { 0: "x" }]) {
    const result = validateSignupAnswer(
      { ...base, answers: { likes: raw } },
      rules({ questions }),
    );
    assert.deepEqual(
      !result.ok && result.errors,
      { likes: "invalid" },
      JSON.stringify(raw),
    );
  }
});

test("Telegram and country are read only when the form asks for them", () => {
  const ignored = validateSignupAnswer(
    { ...base, country: "PL", telegram: "@x y" },
    rules(),
  );
  assert.equal(ignored.ok && ignored.value.telegram, null);
  assert.equal(ignored.ok && ignored.value.country, null);

  const asked = validateSignupAnswer(
    { ...base, country: "pl", telegram: "maria_k" },
    rules({ asksCountry: true, asksTelegram: true }),
  );
  assert.equal(asked.ok && asked.value.telegram, "@maria_k");
  assert.equal(asked.ok && asked.value.country, "PL");

  const empty = validateSignupAnswer(
    base,
    rules({ asksCountry: true, asksTelegram: true }),
  );
  assert.equal(empty.ok && empty.value.telegram, null);
});

test("one tariff is taken as given, several must be picked from the form's own", () => {
  const single = validateSignupAnswer(base, rules({ offerIds: ["off_a"] }));
  assert.equal(single.ok && single.value.offerId, "off_a");

  const missing = validateSignupAnswer(base, rules({ offerIds: ["off_a", "off_b"] }));
  assert.deepEqual(!missing.ok && missing.errors, { offerId: "required" });

  const foreign = validateSignupAnswer(
    { ...base, offerId: "off_z" },
    rules({ offerIds: ["off_a", "off_b"] }),
  );
  assert.deepEqual(!foreign.ok && foreign.errors, { offerId: "invalid" });
});

test("own questions: required, length, single vs several, unknown codes", () => {
  const questions: SignupFormRules["questions"] = [
    {
      id: "exp",
      isRequired: true,
      kind: "single_choice",
      label: "Experience",
      options: [
        { code: "a", label: "A" },
        { code: "b", label: "B" },
      ],
    },
    {
      id: "likes",
      isRequired: false,
      kind: "multi_choice",
      label: "Likes",
      options: [
        { code: "x", label: "X" },
        { code: "y", label: "Y" },
      ],
    },
    { id: "goal", isRequired: false, kind: "short_text", label: "Goal", options: [] },
    { id: "about", isRequired: false, kind: "long_text", label: "About", options: [] },
  ];

  const missing = validateSignupAnswer({ ...base, answers: {} }, rules({ questions }));
  assert.deepEqual(!missing.ok && missing.errors, { exp: "required" });

  const wrong = validateSignupAnswer(
    {
      ...base,
      answers: {
        about: "z".repeat(1001),
        exp: ["a", "b"],
        goal: "g".repeat(201),
        likes: ["x", "q"],
      },
    },
    rules({ questions }),
  );
  assert.deepEqual(!wrong.ok && wrong.errors, {
    about: "too_long",
    exp: "invalid",
    goal: "too_long",
    likes: "invalid",
  });

  const fine = validateSignupAnswer(
    {
      ...base,
      answers: { about: "  Three years  ", exp: ["b"], goal: "", likes: ["y", "x"] },
    },
    rules({ questions }),
  );
  assert.deepEqual(fine.ok && fine.value.values, [
    { optionCodes: ["b"], questionId: "exp", textValue: null },
    { optionCodes: ["y", "x"], questionId: "likes", textValue: null },
    { optionCodes: null, questionId: "about", textValue: "Three years" },
  ]);
});

test("Anna's texts fall back to English when a language is left empty", () => {
  const title = { en: "Online Group", pl: "", ru: "Онлайн-группа" };
  assert.equal(pickLocalizedText(title, "ru"), "Онлайн-группа");
  assert.equal(pickLocalizedText(title, "pl"), "Online Group");
  assert.equal(pickLocalizedText({ en: "Only English" }, "ru"), "Only English");
});

test("a round is open only while published, opened, before its date and not paid out", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const round: SignupRoundSnapshot = {
    closesAt: new Date("2026-12-20T23:59:00Z"),
    isOpen: true,
    openedAt: new Date("2026-12-01T00:00:00Z"),
    seatLimit: 20,
  };
  const state = (
    overrides: Partial<typeof round>,
    seatsTaken = 0,
    publishedAt: Date | null = now,
  ) =>
    getSignupRoundState({
      seatsTaken,
      now,
      publishedAt,
      round: { ...round, ...overrides },
    });

  assert.equal(state({}), "open");
  assert.equal(state({}, 0, null), "draft");
  assert.equal(state({ isOpen: false }), "closed");
  assert.equal(state({ closesAt: new Date("2026-12-09T00:00:00Z") }), "closed");
  assert.equal(state({}, 20), "full");
  // Closed by hand is closed, however many seats are paid.
  assert.equal(state({ isOpen: false }, 20), "closed");
  assert.equal(state({ closesAt: null, seatLimit: null }, 500), "open");
  assert.equal(
    getSignupRoundState({ seatsTaken: 0, now, publishedAt: now, round: null }),
    "closed",
  );
});
