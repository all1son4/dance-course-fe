import assert from "node:assert/strict";
import test from "node:test";

import {
  parseSignupAnswerPatch,
  parseSignupFormCreate,
  parseSignupFormSettings,
  parseSignupManualAnswer,
  parseSignupQuestionDraft,
} from "./admin-input";
import { slugFromTitle } from "./slug";

const PRODUCT_ID = "0b6f3a52-8f0e-4a39-9b9e-3a6f2c1d4e5f";

const settings = (overrides: Record<string, unknown> = {}) => ({
  asksCountry: false,
  asksTelegram: true,
  binding: { kind: "product", productId: PRODUCT_ID },
  descriptionEn: "A regular training format.",
  descriptionPl: "  ",
  descriptionRu: "Регулярный формат.",
  round: { closesAt: null, label: " 4.0 ", seatLimit: 20 },
  slug: "online-group-4",
  titleEn: "Online Group 4.0",
  titlePl: "",
  titleRu: null,
  ...overrides,
});

test("a title becomes an address Anna can keep", () => {
  assert.equal(slugFromTitle("Online Group 4.0"), "online-group-4");
  assert.equal(slugFromTitle("Online Group 4.5"), "online-group-4-5");
  assert.equal(slugFromTitle("  Impro Room — Grudzień "), "impro-room-december");
  assert.equal(slugFromTitle("Начинающие — январь"), "beginners-january");
  assert.equal(slugFromTitle("Воркшоп в январе"), "workshop-january");
  assert.equal(
    slugFromTitle("Запись на мастер-класс по хореографии"),
    "masterclass-choreography",
  );
  assert.equal(slugFromTitle("Продолжающие, февраль 2027"), "advanced-february-2027");
  assert.equal(
    slugFromTitle("Warsztaty dla początkujących — maj"),
    "workshop-beginners-may",
  );
  // Words the list does not know are spelled softly, whole words only.
  assert.equal(slugFromTitle("Летний интенсив"), "letny-intensive");
  assert.equal(slugFromTitle("Хилс с Анной"), "khils-anna");
  assert.equal(slugFromTitle("Красный зал"), "krasny-zal");
  assert.equal(slugFromTitle("Marcin & friends"), "marcin-friends");
  assert.equal(slugFromTitle("— в —"), "");
  assert.ok(slugFromTitle("Очень ".repeat(20)).length <= 60);
});

test("a new form needs an English title, a valid address and a binding", () => {
  assert.deepEqual(
    parseSignupFormCreate({
      binding: { kind: "none" },
      slug: "Impro-Room",
      titleEn: " Impro ",
    }),
    {
      ok: true,
      value: { binding: { kind: "none" }, slug: "impro-room", titleEn: "Impro" },
    },
  );
  assert.deepEqual(
    parseSignupFormCreate({ binding: { kind: "none" }, slug: "x", titleEn: "" }),
    {
      ok: false,
      error: "title_required",
    },
  );
  for (const slug of ["", "-a", "a--b", "ą", "a b", "a".repeat(61)]) {
    assert.deepEqual(
      parseSignupFormCreate({ binding: { kind: "none" }, slug, titleEn: "T" }),
      { ok: false, error: "slug_invalid" },
      slug,
    );
  }
  assert.deepEqual(
    parseSignupFormCreate({
      binding: { kind: "place", place: "studio" },
      slug: "a",
      titleEn: "T",
    }),
    { ok: false, error: "binding_invalid" },
  );
});

test("the editor's save turns blank translations into null and checks the round", () => {
  const result = parseSignupFormSettings(settings());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.titlePl, null);
  assert.equal(result.value.titleRu, null);
  assert.equal(result.value.descriptionPl, null);
  assert.equal(result.value.descriptionRu, "Регулярный формат.");
  assert.deepEqual(result.value.round, { closesAt: null, label: "4.0", seatLimit: 20 });

  const dated = parseSignupFormSettings(
    settings({
      round: { closesAt: "2026-12-20T22:59:00.000Z", label: "4.0", seatLimit: null },
    }),
  );
  assert.equal(
    dated.ok && dated.value.round.closesAt?.toISOString(),
    "2026-12-20T22:59:00.000Z",
  );

  for (const [round, error] of [
    [{ label: "", seatLimit: null, closesAt: null }, "round_label_invalid"],
    [{ label: "4.0", seatLimit: 0, closesAt: null }, "seat_limit_invalid"],
    [{ label: "4.0", seatLimit: 2.5, closesAt: null }, "seat_limit_invalid"],
    [{ label: "4.0", seatLimit: null, closesAt: "soon" }, "closes_at_invalid"],
  ] as const) {
    assert.deepEqual(
      parseSignupFormSettings(settings({ round })),
      { ok: false, error },
      error,
    );
  }
  assert.deepEqual(parseSignupFormSettings(settings({ titleEn: "x".repeat(121) })), {
    ok: false,
    error: "text_too_long",
  });
});

test("a choice question keeps its option codes and drops blank rows", () => {
  let counter = 0;
  const makeCode = () => `new${(counter += 1)}`;
  const result = parseSignupQuestionDraft(
    {
      isRequired: true,
      kind: "single_choice",
      labelEn: "Dance experience?",
      labelRu: "Опыт в танцах?",
      options: [
        { code: "none", labels: { en: "Not yet", ru: "Пока нет" } },
        { labels: { en: "A little" } },
        { labels: { en: " ", ru: "" } },
        { code: "none", labels: { en: "Duplicate code" } },
      ],
    },
    makeCode,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.options, [
    { code: "none", labels: { en: "Not yet", ru: "Пока нет" } },
    { code: "new1", labels: { en: "A little" } },
    { code: "new2", labels: { en: "Duplicate code" } },
  ]);
  assert.equal(result.value.labelPl, null);
});

test("a question is refused without a label, a kind or options", () => {
  const base = { isRequired: false, labelEn: "Why?", kind: "short_text" };
  assert.equal(parseSignupQuestionDraft(base).ok, true);
  // A text question never keeps options, even if the dialog still had some.
  const text = parseSignupQuestionDraft({ ...base, options: [{ labels: { en: "x" } }] });
  assert.equal(text.ok && text.value.options, null);
  assert.deepEqual(parseSignupQuestionDraft({ ...base, labelEn: " " }), {
    ok: false,
    error: "question_label_required",
  });
  assert.deepEqual(parseSignupQuestionDraft({ ...base, kind: "date" }), {
    ok: false,
    error: "question_kind_invalid",
  });
  assert.deepEqual(
    parseSignupQuestionDraft({ ...base, kind: "multi_choice", options: [] }),
    {
      ok: false,
      error: "options_required",
    },
  );
  assert.deepEqual(
    parseSignupQuestionDraft({
      ...base,
      kind: "multi_choice",
      options: [{ labels: { ru: "Только по-русски" } }],
    }),
    { ok: false, error: "option_label_required" },
  );
});

test("a row added by hand needs only a name; contacts are normalised like checkout", () => {
  const result = parseSignupManualAnswer({
    country: "pl",
    email: " Ola@Example.com ",
    fullName: "  Ola   W ",
    instagram: "https://www.instagram.com/Ola.Wis/",
    paid: true,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.fullName, "Ola W");
  assert.equal(result.value.email, "Ola@Example.com");
  assert.equal(result.value.instagram, "ola.wis");
  assert.equal(result.value.country, "PL");
  assert.equal(result.value.paid, true);
  assert.equal(result.value.telegram, null);

  assert.deepEqual(parseSignupManualAnswer({ fullName: "Ирина" }), {
    ok: true,
    value: {
      country: null,
      email: null,
      fullName: "Ирина",
      instagram: null,
      note: "",
      offerId: null,
      paid: false,
      telegram: null,
    },
  });
  assert.deepEqual(parseSignupManualAnswer({ fullName: " " }), {
    ok: false,
    error: "full_name_invalid",
  });
  assert.deepEqual(parseSignupManualAnswer({ email: "nope", fullName: "A" }), {
    ok: false,
    error: "email_invalid",
  });
});

test("an answer patch is one change: payment, a mark or the note", () => {
  assert.deepEqual(parseSignupAnswerPatch({ paid: false }), {
    ok: true,
    value: { kind: "paid", paid: false },
  });
  assert.deepEqual(parseSignupAnswerPatch({ markId: PRODUCT_ID, on: true }), {
    ok: true,
    value: { kind: "mark", markId: PRODUCT_ID, on: true },
  });
  assert.deepEqual(parseSignupAnswerPatch({ note: "  перевод на карту " }), {
    ok: true,
    value: { kind: "note", note: "перевод на карту" },
  });
  assert.deepEqual(parseSignupAnswerPatch({ markId: "x", on: true }), {
    ok: false,
    error: "invalid_request_body",
  });
});
