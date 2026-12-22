import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getDatabaseClient } from "@/db/client";
import type { SignupFormSettingsInput } from "@/lib/signup-forms/admin-input";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The admin side of the sign-up forms against a real database: a new form is a
 * draft with a closed first round; the address and binding stay once someone has
 * answered; questions change only while the round is closed and an answered one
 * is retired, not rewritten; opening refuses a past date and a full limit (seats
 * are payments); «Новый набор» archives the round with its answers; the answers
 * table reads site payments, hand ticks and marks; a row added by hand keeps the
 * repeat guard. Every form carries this run's slug prefix and is deleted after.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
process.env.DATABASE_ENV = "development";
process.env.DATABASE_DEV_DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });
const applicationClient = getDatabaseClient();
const run = randomUUID().slice(0, 8);

const admin = () => import("@/db/signup-forms-admin");

after(async () => {
  await client`DELETE FROM purchases WHERE payment_intent_id LIKE ${`pi_${run}_%`}`;
  // The clients the answers of this run made (an answer puts its author in the base).
  await client`
    DELETE FROM customers WHERE id IN (
      SELECT a.customer_id FROM signup_answers a JOIN signup_forms f ON f.id = a.form_id
      WHERE f.slug LIKE ${`t${run}-%`}
      UNION SELECT t.customer_id FROM customer_form_traces t JOIN signup_forms f ON f.id = t.form_id
      WHERE f.slug LIKE ${`t${run}-%`})`;
  await client`DELETE FROM signup_forms WHERE slug LIKE ${`t${run}-%`}`;
  await client`DELETE FROM products WHERE code LIKE ${`t${run}-%`}`;
  await Promise.all([client.end(), applicationClient.end()]);
});

const slug = (name: string) => `t${run}-${name}`;

const createDraft = async (
  name: string,
  binding: SignupFormSettingsInput["binding"] = { kind: "none" },
) => {
  const result = await (
    await admin()
  ).createSignupForm(
    { binding, slug: slug(name), titleEn: `Form ${name}` },
    new Date("2026-11-15T12:00:00Z"),
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  const formId = result.ok ? result.formId : "";
  // A new form has no description yet; opening needs one.
  await client`UPDATE signup_forms SET description_en = 'A form for tests.' WHERE id = ${formId}`;
  return formId;
};

const settings = (
  name: string,
  overrides: Partial<SignupFormSettingsInput> = {},
): SignupFormSettingsInput => ({
  asksCountry: false,
  asksTelegram: false,
  binding: { kind: "none" },
  descriptionEn: "A form for tests.",
  descriptionPl: null,
  descriptionRu: null,
  round: { closesAt: null, label: "Ноябрь 2026", seatLimit: null },
  slug: slug(name),
  titleEn: `Form ${name}`,
  titlePl: null,
  titleRu: null,
  ...overrides,
});

const currentRoundId = async (formId: string) => {
  const [round] = await client<{ id: string }[]>`
    SELECT id FROM signup_form_rounds WHERE form_id = ${formId} AND archived_at IS NULL`;
  return round!.id;
};

/** A site answer straight into the table, as the public API would store it. */
const siteAnswer = async (formId: string, key: string) => {
  const roundId = await currentRoundId(formId);
  const email = `${key}@${run}.test`;
  const [row] = await client<{ id: string }[]>`
    INSERT INTO signup_answers (form_id, round_id, source, submission_key, full_name, email,
      normalized_email, instagram_username, locale, privacy_policy_version)
    VALUES (${formId}, ${roundId}, 'site', ${randomUUID()}, ${`Person ${key}`}, ${email},
      ${email}, ${`${key.replace(/-/gu, "_")}.${run}`}, 'pl', 'privacy-policy-v2')
    RETURNING id`;
  return { email, id: row!.id, instagram: `${key.replace(/-/gu, "_")}.${run}`, roundId };
};

test("a new form is a draft with a closed first round named by its binding", async () => {
  const { readSignupFormForAdmin } = await admin();
  const placeForm = await createDraft("impro", { kind: "place", place: "impro-room" });
  const otherForm = await createDraft("other");

  const place = await readSignupFormForAdmin(placeForm, new Date("2026-11-15T12:00:00Z"));
  assert.equal(place?.phase, "draft");
  assert.equal(place?.round?.label, "Ноябрь");
  assert.equal(place?.round?.isOpen, false);
  assert.deepEqual(place?.binding, { kind: "place", place: "impro-room" });
  assert.equal(place?.nextRoundLabel, "Декабрь");
  assert.equal((await readSignupFormForAdmin(otherForm))?.round?.label, "Ноябрь 2026");

  const { createSignupForm } = await admin();
  assert.deepEqual(
    await createSignupForm({
      binding: { kind: "none" },
      slug: slug("impro"),
      titleEn: "Again",
    }),
    { details: undefined, error: "slug_taken", ok: false },
  );
  assert.deepEqual(
    await createSignupForm({
      binding: { kind: "place", place: "impro-room" },
      slug: slug("impro-2"),
      titleEn: "Second Impro",
    }),
    { details: undefined, error: "binding_taken", ok: false },
  );
  // The place is free again for later runs.
  await client`DELETE FROM signup_forms WHERE id = ${placeForm}`;
});

test("opening refuses an empty description, a past date and a full limit", async () => {
  const { openSignupForm, readSignupFormForAdmin, saveSignupForm, closeSignupForm } =
    await admin();
  const formId = await createDraft("open");
  await client`UPDATE signup_forms SET description_en = '' WHERE id = ${formId}`;
  assert.equal((await openSignupForm(formId)).ok, false);

  // The editor refuses a new date in the past (a slip of the year)…
  assert.deepEqual(
    await saveSignupForm(
      formId,
      settings("open", {
        round: {
          closesAt: new Date("2020-01-01T00:00:00Z"),
          label: "Ноябрь 2026",
          seatLimit: 1,
        },
      }),
    ),
    { details: undefined, error: "closes_at_in_past", ok: false },
  );
  // …but a date that passed on its own still stops the round from opening.
  await client`UPDATE signup_forms SET description_en = 'A form for tests.' WHERE id = ${formId}`;
  await client`UPDATE signup_form_rounds SET closes_at = '2020-01-01T00:00:00Z' WHERE form_id = ${formId}`;
  assert.deepEqual(await openSignupForm(formId), {
    details: undefined,
    error: "closes_at_passed",
    ok: false,
  });

  assert.equal(
    (
      await saveSignupForm(
        formId,
        settings("open", {
          round: { closesAt: null, label: "Ноябрь 2026", seatLimit: 1 },
        }),
      )
    ).ok,
    true,
  );
  assert.equal((await openSignupForm(formId)).ok, true);
  const opened = await readSignupFormForAdmin(formId);
  assert.equal(opened?.phase, "open");
  assert.ok(opened?.publishedAt);
  const firstOpening = opened?.round?.openedAt?.toISOString();

  // One paid answer fills the only seat; closing and reopening needs a higher limit.
  const paid = await siteAnswer(formId, "paid");
  await client`UPDATE signup_answers SET paid_marked_at = now() WHERE id = ${paid.id}`;
  assert.equal((await readSignupFormForAdmin(formId))?.phase, "full");
  assert.equal((await closeSignupForm(formId)).ok, true);
  assert.equal((await readSignupFormForAdmin(formId))?.phase, "closed");
  assert.deepEqual(await openSignupForm(formId), {
    details: { paid: 1, seatLimit: 1 },
    error: "seats_full",
    ok: false,
  });
  assert.equal((await openSignupForm(formId, { raiseSeatLimitTo: 3 })).ok, true);
  const reopened = await readSignupFormForAdmin(formId);
  assert.equal(reopened?.phase, "open");
  assert.equal(reopened?.round?.seatLimit, 3);
  assert.equal(reopened?.round?.paid, 1);
  assert.equal(reopened?.round?.answers, 1);
  assert.equal(reopened?.round?.openedAt?.toISOString(), firstOpening);

  // A published form keeps an English description.
  assert.equal(
    (await saveSignupForm(formId, settings("open", { descriptionEn: "" }))).ok,
    false,
  );
});

test("the address and binding stay after the first answer; fields stay while open", async () => {
  const { openSignupForm, saveSignupForm, closeSignupForm, deleteSignupForm } =
    await admin();
  const formId = await createDraft("locks");
  assert.equal((await saveSignupForm(formId, settings("locks-renamed"))).ok, true);
  assert.equal((await saveSignupForm(formId, settings("locks"))).ok, true);

  assert.equal((await openSignupForm(formId)).ok, true);
  assert.deepEqual(
    await saveSignupForm(formId, settings("locks", { asksTelegram: true })),
    {
      details: undefined,
      error: "fields_locked",
      ok: false,
    },
  );

  await siteAnswer(formId, "locks");
  assert.deepEqual(await saveSignupForm(formId, settings("locks-moved")), {
    details: undefined,
    error: "slug_locked",
    ok: false,
  });
  assert.deepEqual(
    await saveSignupForm(
      formId,
      settings("locks", { binding: { kind: "place", place: "offline-beginners" } }),
    ),
    { details: undefined, error: "binding_locked", ok: false },
  );
  // Texts and the round always change.
  assert.equal(
    (
      await saveSignupForm(
        formId,
        settings("locks", {
          titleRu: "Форма",
          round: { closesAt: null, label: "Ноябрь 2026", seatLimit: 10 },
        }),
      )
    ).ok,
    true,
  );
  assert.equal((await closeSignupForm(formId)).ok, true);
  assert.equal(
    (await saveSignupForm(formId, settings("locks", { asksTelegram: true }))).ok,
    true,
  );
  assert.deepEqual(await deleteSignupForm(formId), {
    details: undefined,
    error: "form_has_answers",
    ok: false,
  });
  const empty = await createDraft("empty");
  assert.deepEqual(await deleteSignupForm(empty), { ok: true });
});

test("an answered question is retired on edit and on removal; questions wait for a closed round", async () => {
  const {
    addSignupQuestion,
    editSignupQuestion,
    openSignupForm,
    closeSignupForm,
    removeSignupQuestion,
    readSignupFormForAdmin,
  } = await admin();
  const formId = await createDraft("questions");
  const draft = {
    isRequired: true,
    kind: "single_choice" as const,
    labelEn: "Experience?",
    labelPl: null,
    labelRu: "Опыт?",
    options: [{ code: "none", labels: { en: "Not yet" } }],
  };
  const added = await addSignupQuestion(formId, draft);
  assert.equal(added.ok, true);
  const questionId = added.ok ? added.questionId : "";
  const second = await addSignupQuestion(formId, {
    ...draft,
    kind: "short_text",
    options: null,
  });
  assert.equal(second.ok, true);

  // Nobody answered yet: the edit stays on the same row.
  const inPlace = await editSignupQuestion(formId, questionId, {
    ...draft,
    labelEn: "Dance experience?",
  });
  assert.deepEqual(inPlace, { ok: true, questionId });

  assert.equal((await openSignupForm(formId)).ok, true);
  assert.deepEqual(await addSignupQuestion(formId, draft), {
    details: undefined,
    error: "questions_locked",
    ok: false,
  });
  const answer = await siteAnswer(formId, "questions");
  await client`
    INSERT INTO signup_answer_values (answer_id, question_id, form_id, option_codes)
    VALUES (${answer.id}, ${questionId}, ${formId}, ARRAY['none'])`;
  assert.equal((await closeSignupForm(formId)).ok, true);

  const edited = await editSignupQuestion(formId, questionId, {
    ...draft,
    labelEn: "Any experience?",
  });
  assert.equal(edited.ok, true);
  const freshId = edited.ok ? edited.questionId : "";
  assert.notEqual(freshId, questionId);
  const [old] = await client<{ retiredAt: Date | null; labelEn: string }[]>`
    SELECT retired_at AS "retiredAt", label_en AS "labelEn" FROM signup_form_questions WHERE id = ${questionId}`;
  assert.ok(old?.retiredAt);
  assert.equal(old?.labelEn, "Dance experience?");

  const detail = await readSignupFormForAdmin(formId);
  assert.deepEqual(
    detail?.questions.map((question) => question.labelEn),
    ["Any experience?", "Experience?"],
  );

  // The unanswered one is deleted outright; an answered one would only retire.
  assert.deepEqual(
    await removeSignupQuestion(formId, second.ok ? second.questionId : ""),
    { ok: true },
  );
  const [questionCount] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM signup_form_questions WHERE form_id = ${formId}`;
  assert.equal(questionCount?.total, 2);
});

test("«Новый набор» archives the round with its answers and starts a closed one", async () => {
  const {
    openSignupForm,
    startNextSignupRound,
    readSignupFormForAdmin,
    listSignupRounds,
  } = await admin();
  const formId = await createDraft("rounds");
  await client`UPDATE signup_form_rounds SET seat_limit = 12 WHERE form_id = ${formId}`;
  assert.equal((await openSignupForm(formId)).ok, true);
  await siteAnswer(formId, "round-one");

  assert.deepEqual(await startNextSignupRound(formId, "Ноябрь 2026"), {
    details: undefined,
    error: "round_label_taken",
    ok: false,
  });
  assert.equal((await startNextSignupRound(formId, "Декабрь 2026")).ok, true);

  const detail = await readSignupFormForAdmin(formId);
  assert.equal(detail?.phase, "closed");
  assert.equal(detail?.round?.label, "Декабрь 2026");
  assert.equal(detail?.round?.answers, 0);
  assert.equal(detail?.round?.seatLimit, 12);
  assert.equal(detail?.round?.closesAt, null);
  assert.equal(detail?.hasAnswers, true);

  const rounds = await listSignupRounds(formId);
  assert.deepEqual(
    rounds.map((round) => [round.label, round.answers, Boolean(round.archivedAt)]),
    [
      ["Декабрь 2026", 0, false],
      ["Ноябрь 2026", 1, true],
    ],
  );
  // The repeat guard starts over: the same person can sign up for the new round.
  await siteAnswer(formId, "round-one");
});

test("the answers table reads site payments, hand ticks, marks and hand-added rows", async () => {
  const {
    addSignupAnswerByHand,
    addSignupMark,
    changeSignupAnswer,
    deleteSignupAnswer,
    openSignupForm,
    readSignupAnswers,
    removeSignupMark,
    startNextSignupRound,
  } = await admin();
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${slug("product")}, ${`prd_${run}`}, ${slug("product")}, 'course', 'Answers test', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  await client`
    INSERT INTO product_offers (external_offer_id, product_id, code, label, sort_order)
    VALUES (${`off_${run}`}, ${product!.id}, 'standard', 'Standard', 0)`;
  const formId = await createDraft("answers", {
    kind: "product",
    productId: product!.id,
  });
  assert.equal((await openSignupForm(formId)).ok, true);

  const buyer = await siteAnswer(formId, "buyer");
  const offline = await siteAnswer(formId, "offline");
  await client`
    INSERT INTO purchases (payment_intent_id, product_id, customer_email_snapshot, amount_minor, currency, stripe_status, outcome, source, succeeded_at)
    VALUES (${`pi_${run}_buyer`}, ${product!.id}, ${buyer.email.toUpperCase()}, 5000, 'pln', 'succeeded', 'succeeded', 'stripe', now())`;

  const contacted = await addSignupMark(formId, "Связалась");
  const inChat = await addSignupMark(formId, "В чате");
  assert.equal(contacted.ok && inChat.ok, true);
  assert.deepEqual(await addSignupMark(formId, "Связалась"), {
    details: undefined,
    error: "mark_label_taken",
    ok: false,
  });
  const contactedId = contacted.ok ? contacted.markId : "";
  const inChatId = inChat.ok ? inChat.markId : "";

  assert.deepEqual(
    await changeSignupAnswer(formId, offline.id, { kind: "paid", paid: true }),
    { ok: true },
  );
  assert.deepEqual(
    await changeSignupAnswer(formId, offline.id, {
      kind: "mark",
      markId: contactedId,
      on: true,
    }),
    { ok: true },
  );
  assert.deepEqual(
    await changeSignupAnswer(formId, offline.id, {
      kind: "note",
      note: "перевод на карту",
    }),
    { ok: true },
  );
  // A tick on, then off again, leaves the row as it was.
  for (const on of [true, false]) {
    assert.deepEqual(
      await changeSignupAnswer(formId, buyer.id, { kind: "mark", markId: inChatId, on }),
      { ok: true },
    );
  }
  assert.deepEqual(
    await changeSignupAnswer(formId, offline.id, {
      kind: "mark",
      markId: randomUUID(),
      on: true,
    }),
    { details: undefined, error: "mark_not_found", ok: false },
  );

  const hand = await addSignupAnswerByHand(formId, buyer.roundId, {
    country: null,
    email: null,
    fullName: "Тест Вручную",
    instagram: null,
    note: "записалась в директе",
    offerId: `off_${run}`,
    paid: false,
    telegram: "@test_by_hand",
  });
  assert.equal(hand.ok, true);
  assert.deepEqual(
    await addSignupAnswerByHand(formId, buyer.roundId, {
      country: null,
      email: buyer.email.toUpperCase(),
      fullName: "Same person",
      instagram: null,
      note: "",
      offerId: null,
      paid: false,
      telegram: null,
    }),
    { details: undefined, error: "answer_duplicate", ok: false },
  );
  assert.deepEqual(
    await addSignupAnswerByHand(formId, buyer.roundId, {
      country: null,
      email: null,
      fullName: "Wrong tariff",
      instagram: null,
      note: "",
      offerId: "off_unknown",
      paid: false,
      telegram: null,
    }),
    { details: undefined, error: "offer_invalid", ok: false },
  );

  const page = await readSignupAnswers(formId, buyer.roundId);
  assert.ok(page);
  assert.equal(page.round.answers, 3);
  assert.equal(page.round.paid, 2);
  assert.deepEqual(page.tariffs, [{ id: `off_${run}`, label: "Standard" }]);
  assert.deepEqual(
    page.marks.map((mark) => [mark.label, mark.position]),
    [
      ["Связалась", 0],
      ["В чате", 1],
    ],
  );
  const byName = new Map(page.answers.map((answer) => [answer.fullName, answer]));
  assert.ok(byName.get("Person buyer")?.paidOnSiteAt instanceof Date);
  assert.equal(byName.get("Person buyer")?.paidByHandAt, null);

  // An invitation to the same email pays for the answer while it is marked so.
  const invited = await siteAnswer(formId, "invited");
  const invitationId = `adm_offer_pi_${run}_invited`;
  await client`
    INSERT INTO purchases (payment_intent_id, product_id, customer_email_snapshot, amount_minor,
      currency, stripe_status, outcome, source, invitation_payment, succeeded_at)
    VALUES (${invitationId}, ${product!.id}, ${invited.email.toUpperCase()}, 0, 'pln',
      'succeeded', 'succeeded', 'admin_offer_link', 'awaiting', now())`;
  const invitedAnswer = async () => {
    const now = await readSignupAnswers(formId, buyer.roundId);
    return {
      answer: now!.answers.find((answer) => answer.id === invited.id),
      paid: now!.round.paid,
    };
  };
  for (const payment of ["awaiting", "gift", null] as const) {
    await client`UPDATE purchases SET invitation_payment = ${payment}
      WHERE payment_intent_id = ${invitationId}`;
    assert.equal((await invitedAnswer()).answer?.paidOffsiteAt, null);
    assert.equal((await invitedAnswer()).paid, 2);
  }
  await client`UPDATE purchases SET invitation_payment = 'paid_offsite'
    WHERE payment_intent_id = ${invitationId}`;
  assert.ok((await invitedAnswer()).answer?.paidOffsiteAt instanceof Date);
  assert.equal((await invitedAnswer()).answer?.paidOnSiteAt, null);
  assert.equal((await invitedAnswer()).paid, 3);
  await client`DELETE FROM purchases WHERE payment_intent_id = ${invitationId}`;
  await client`DELETE FROM signup_answers WHERE id = ${invited.id}`;
  assert.equal(byName.get("Person offline")?.paidOnSiteAt, null);
  assert.ok(byName.get("Person offline")?.paidByHandAt);
  assert.deepEqual(byName.get("Person offline")?.markIds, [contactedId]);
  assert.deepEqual(byName.get("Person buyer")?.markIds, []);
  assert.equal(byName.get("Person offline")?.note, "перевод на карту");
  assert.equal(byName.get("Тест Вручную")?.source, "admin");
  assert.equal(byName.get("Тест Вручную")?.offerLabel, "Standard");
  assert.equal(byName.get("Тест Вручную")?.telegram, "@test_by_hand");

  // A mark that goes away takes its ticks with it; the next mark keeps its tone slot.
  assert.deepEqual(await removeSignupMark(formId, contactedId), { ok: true });
  const third = await addSignupMark(formId, "Пришла");
  assert.equal(third.ok, true);
  const afterRemoval = await readSignupAnswers(formId, buyer.roundId);
  assert.deepEqual(
    afterRemoval?.marks.map((mark) => [mark.label, mark.position]),
    [
      ["В чате", 1],
      ["Пришла", 2],
    ],
  );
  assert.deepEqual(
    afterRemoval?.answers.find((answer) => answer.id === offline.id)?.markIds,
    [],
  );

  assert.deepEqual(await deleteSignupAnswer(formId, offline.id), { ok: true });
  assert.deepEqual(await deleteSignupAnswer(formId, offline.id), {
    details: undefined,
    error: "not_found",
    ok: false,
  });

  // Rows go into the current round only.
  assert.equal((await startNextSignupRound(formId, "Декабрь 2026")).ok, true);
  assert.deepEqual(
    await addSignupAnswerByHand(formId, buyer.roundId, {
      country: null,
      email: null,
      fullName: "Late",
      instagram: null,
      note: "",
      offerId: null,
      paid: false,
      telegram: null,
    }),
    { details: undefined, error: "round_archived", ok: false },
  );

  await client`DELETE FROM purchases WHERE payment_intent_id = ${`pi_${run}_buyer`}`;
  await client`DELETE FROM signup_forms WHERE id = ${formId}`;
});

test("a site purchase pays a seat only while its round is current, «@» or capitals aside", async () => {
  const { openSignupForm, readSignupAnswers, startNextSignupRound } = await admin();
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${slug("window")}, ${`prd_window_${run}`}, ${slug("window")}, 'course', 'Window test', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  const formId = await createDraft("window", { kind: "product", productId: product!.id });
  assert.equal((await openSignupForm(formId)).ok, true);

  const byHandle = await siteAnswer(formId, "handle");
  const later = await siteAnswer(formId, "later");
  const buy = (key: string, email: string | null, instagram: string | null, at: string) =>
    client`
      INSERT INTO purchases (payment_intent_id, product_id, customer_email_snapshot,
        customer_instagram_username_snapshot, amount_minor, currency, stripe_status, outcome,
        source, succeeded_at)
      VALUES (${`pi_${run}_${key}`}, ${product!.id}, ${email}, ${instagram}, 5000, 'pln',
        'succeeded', 'succeeded', 'stripe', ${at}::timestamptz)`;
  // Another email, the same handle written with «@» and capitals.
  await buy(
    "handle",
    `other@${run}.test`,
    `@${byHandle.instagram.toUpperCase()}`,
    "now()",
  );

  const current = await readSignupAnswers(formId, byHandle.roundId);
  assert.equal(current?.round.paid, 1);

  // The round goes to the archive; a purchase made after that belongs to the next one.
  assert.equal((await startNextSignupRound(formId, "Next")).ok, true);
  await buy("later", later.email, null, new Date(Date.now() + 60_000).toISOString());
  const archived = await readSignupAnswers(formId, byHandle.roundId);
  const byName = new Map(archived?.answers.map((answer) => [answer.fullName, answer]));
  assert.ok(byName.get("Person handle")?.paidOnSiteAt instanceof Date);
  assert.equal(byName.get("Person later")?.paidOnSiteAt, null);
  assert.equal(archived?.round.paid, 1);

  await client`DELETE FROM purchases WHERE payment_intent_id IN (${`pi_${run}_handle`}, ${`pi_${run}_later`})`;
  await client`DELETE FROM signup_forms WHERE id = ${formId}`;
});

test("the site's cards see published bound forms with their state now", async () => {
  const { openSignupForm, closeSignupForm, saveSignupForm } = await admin();
  const { readPublishedSignupForms } = await import("@/db/signup-forms");
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${slug("cards")}, ${`prd_cards_${run}`}, ${slug("cards")}, 'course', 'Cards test', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  const bound = await createDraft("cards-product", {
    kind: "product",
    productId: product!.id,
  });
  const unbound = await createDraft("cards-unbound");
  const ours = async () =>
    (await readPublishedSignupForms()).filter((form) =>
      form.slug.startsWith(`t${run}-cards`),
    );

  // A draft and an unbound form are never a card's target.
  assert.equal((await openSignupForm(unbound)).ok, true);
  assert.deepEqual(await ours(), []);

  assert.equal((await openSignupForm(bound)).ok, true);
  assert.deepEqual(await ours(), [
    {
      place: null,
      productExternalId: `prd_cards_${run}`,
      slug: slug("cards-product"),
      state: "open",
    },
  ]);

  // One seat, paid by hand: the card sees the form full.
  assert.equal(
    (
      await saveSignupForm(
        bound,
        settings("cards-product", {
          binding: { kind: "product", productId: product!.id },
          round: { closesAt: null, label: "Ноябрь 2026", seatLimit: 1 },
        }),
      )
    ).ok,
    true,
  );
  const paid = await siteAnswer(bound, "cards-paid");
  await client`UPDATE signup_answers SET paid_marked_at = now() WHERE id = ${paid.id}`;
  assert.equal((await ours())[0]?.state, "full");

  // Closed by hand it is simply closed: seats are not counted for a closed round.
  assert.equal((await closeSignupForm(bound)).ok, true);
  assert.equal((await ours())[0]?.state, "closed");

  await client`DELETE FROM signup_forms WHERE id IN (${bound}, ${unbound})`;
});

test("answers stay 12 months after their round stopped taking answers, then go", async () => {
  const { deleteExpiredSignupAnswers, readSignupAnswers } = await admin();
  const now = new Date("2027-12-15T03:00:00Z");

  // One form per case (a form has one current round): label, is_open,
  // opened_at, closed_at, closes_at, archived_at.
  const cases = [
    [
      "archived-old",
      false,
      "2026-10-01T00:00:00Z",
      "2026-11-20T00:00:00Z",
      null,
      "2026-11-30T00:00:00Z",
    ],
    ["closed-recent", false, "2026-11-01T00:00:00Z", "2027-01-10T00:00:00Z", null, null],
    ["date-passed", true, "2026-09-01T00:00:00Z", null, "2026-12-01T00:00:00Z", null],
    ["open-endless", true, "2026-09-01T00:00:00Z", null, null, null],
    ["date-ahead", true, "2027-11-01T00:00:00Z", null, "2028-01-31T00:00:00Z", null],
  ] as const;
  const rounds = new Map<string, { formId: string; roundId: string }>();
  for (const [label, isOpen, openedAt, closedAt, closesAt, archivedAt] of cases) {
    const formId = await createDraft(`retention-${label}`);
    await client`UPDATE signup_forms SET published_at = '2026-01-01T00:00:00Z' WHERE id = ${formId}`;
    await client`DELETE FROM signup_form_rounds WHERE form_id = ${formId}`;
    const [round] = await client<{ id: string }[]>`
      INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at, closed_at, closes_at, archived_at)
      VALUES (${formId}, ${label}, ${isOpen}, ${openedAt}, ${closedAt}, ${closesAt}, ${archivedAt})
      RETURNING id`;
    const [answer] = await client<{ id: string }[]>`
      INSERT INTO signup_answers (form_id, round_id, source, full_name)
      VALUES (${formId}, ${round!.id}, 'admin', ${`Person ${label}`})
      RETURNING id`;
    const [mark] = await client<{ id: string }[]>`
      INSERT INTO signup_form_marks (form_id, label, position) VALUES (${formId}, 'Связалась', 0)
      RETURNING id`;
    await client`
      INSERT INTO signup_answer_marks (answer_id, mark_id, form_id)
      VALUES (${answer!.id}, ${mark!.id}, ${formId})`;
    rounds.set(label, { formId, roundId: round!.id });
  }
  const formIds = [...rounds.values()].map((round) => round.formId);
  const read = (label: string, at: Date) =>
    readSignupAnswers(rounds.get(label)!.formId, rounds.get(label)!.roundId, at);

  // Closed by hand on 20 Nov 2026 and archived later: kept until 20 Nov 2027.
  assert.equal(
    (await read("archived-old", now))?.round.eraseAfter?.toISOString(),
    "2027-11-20T00:00:00.000Z",
  );
  assert.equal((await read("open-endless", now))?.round.eraseAfter, null);
  assert.equal((await read("date-ahead", now))?.round.eraseAfter, null);

  // The night before the date-passed round's 12 months only the old archive goes;
  // a night later the date-passed round follows. Other runs' rounds are not ours to
  // count, so only this test's forms are checked.
  const remaining = async () =>
    (
      await client<{ label: string }[]>`
        SELECT r.label FROM signup_answers a JOIN signup_form_rounds r ON r.id = a.round_id
        WHERE a.form_id IN ${client(formIds)} ORDER BY r.label`
    ).map((row) => row.label);
  await deleteExpiredSignupAnswers(new Date("2027-11-30T23:00:00Z"));
  assert.deepEqual(await remaining(), [
    "closed-recent",
    "date-ahead",
    "date-passed",
    "open-endless",
  ]);
  await deleteExpiredSignupAnswers(now);
  assert.deepEqual(await remaining(), ["closed-recent", "date-ahead", "open-endless"]);

  const [tickCount] = await client<{ ticks: number }[]>`
    SELECT count(*)::int AS ticks FROM signup_answer_marks WHERE form_id IN ${client(formIds)}`;
  assert.equal(tickCount?.ticks, 3);
  // Every form and round stays.
  const [roundCount] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM signup_form_rounds WHERE form_id IN ${client(formIds)}`;
  assert.equal(roundCount?.total, 5);

  await client`DELETE FROM signup_forms WHERE id IN ${client(formIds)}`;
});

test("one form's ids never touch another form's rows", async () => {
  const {
    addSignupMark,
    changeSignupAnswer,
    deleteSignupAnswer,
    openSignupForm,
    findSignupAnswerRound,
    readSignupAnswers,
    removeSignupMark,
  } = await admin();
  const mine = await createDraft("scope-mine");
  const theirs = await createDraft("scope-theirs");
  assert.equal((await openSignupForm(theirs)).ok, true);
  const answer = await siteAnswer(theirs, "scope");
  const mark = await addSignupMark(theirs, "Связалась");
  const markId = mark.ok ? mark.markId : "";
  const refused = { details: undefined, error: "not_found", ok: false };

  assert.deepEqual(
    await changeSignupAnswer(mine, answer.id, { kind: "paid", paid: true }),
    refused,
  );
  assert.deepEqual(
    await changeSignupAnswer(mine, answer.id, { kind: "note", note: "x" }),
    refused,
  );
  assert.deepEqual(await deleteSignupAnswer(mine, answer.id), refused);
  assert.deepEqual(await removeSignupMark(mine, markId), refused);
  assert.equal(await readSignupAnswers(mine, answer.roundId), null);
  assert.equal(await findSignupAnswerRound(mine, answer.id), null);
  assert.equal(await findSignupAnswerRound(theirs, answer.id), answer.roundId);

  const [row] = await client<{ paid: Date | null; note: string }[]>`
    SELECT paid_marked_at AS paid, note FROM signup_answers WHERE id = ${answer.id}`;
  assert.deepEqual(row, { note: "", paid: null });
  await client`DELETE FROM signup_forms WHERE id IN (${mine}, ${theirs})`;
});

test("closing twice keeps the first moment; reopening starts the retention clock over", async () => {
  const { closeSignupForm, openSignupForm, readSignupAnswers } = await admin();
  const formId = await createDraft("close-twice");
  assert.equal((await openSignupForm(formId)).ok, true);
  const answer = await siteAnswer(formId, "close-twice");
  assert.equal(
    (await closeSignupForm(formId, new Date("2027-01-10T00:00:00Z"))).ok,
    true,
  );
  assert.equal(
    (await closeSignupForm(formId, new Date("2027-03-01T00:00:00Z"))).ok,
    true,
  );
  const closed = await readSignupAnswers(
    formId,
    answer.roundId,
    new Date("2027-04-01T00:00:00Z"),
  );
  assert.equal(closed?.round.eraseAfter?.toISOString(), "2028-01-10T00:00:00.000Z");

  assert.equal((await openSignupForm(formId)).ok, true);
  const reopened = await readSignupAnswers(formId, answer.roundId);
  assert.equal(reopened?.round.eraseAfter, null);
  await client`DELETE FROM signup_forms WHERE id = ${formId}`;
});

test("a round past its date is closed for every lock, and a new date does not reopen it", async () => {
  const {
    addSignupQuestion,
    closeSignupForm,
    openSignupForm,
    readSignupFormForAdmin,
    saveSignupForm,
  } = await admin();
  const formId = await createDraft("ended");
  assert.equal((await openSignupForm(formId)).ok, true);
  // The date passes while the round is open: `is_open` stays true until the admin acts.
  const passed = new Date(Date.now() - 60 * 60_000);
  await client`
    UPDATE signup_form_rounds SET closes_at = ${passed}
    WHERE form_id = ${formId} AND archived_at IS NULL`;
  assert.equal((await readSignupFormForAdmin(formId))?.phase, "ended");

  // Nothing is answering any more: questions and fields can change.
  const question = await addSignupQuestion(formId, {
    isRequired: false,
    kind: "short_text",
    labelEn: "City?",
    labelPl: null,
    labelRu: null,
    options: null,
  });
  assert.equal(question.ok, true, JSON.stringify(question));
  const unchangedDate = settings("ended", {
    asksTelegram: true,
    round: { closesAt: passed, label: "Ноябрь 2026", seatLimit: null },
  });
  assert.equal((await saveSignupForm(formId, unchangedDate)).ok, true);

  // A new date keeps the round closed, closed at the date that passed.
  const later = new Date(Date.now() + 7 * 24 * 60 * 60_000);
  assert.equal(
    (
      await saveSignupForm(
        formId,
        settings("ended", {
          asksTelegram: true,
          round: { closesAt: later, label: "Ноябрь 2026", seatLimit: null },
        }),
      )
    ).ok,
    true,
  );
  const [closed] = await client<{ closed_at: Date | null; is_open: boolean }[]>`
    SELECT closed_at, is_open FROM signup_form_rounds
    WHERE form_id = ${formId} AND archived_at IS NULL`;
  assert.equal(closed?.is_open, false);
  assert.equal(closed?.closed_at?.getTime(), passed.getTime());
  assert.equal((await readSignupFormForAdmin(formId))?.phase, "closed");

  // «Открыть запись» opens it; «Закрыть» on a round past its date keeps that date.
  assert.equal((await openSignupForm(formId)).ok, true);
  assert.equal((await readSignupFormForAdmin(formId))?.phase, "open");
  await client`
    UPDATE signup_form_rounds SET closes_at = ${passed}
    WHERE form_id = ${formId} AND archived_at IS NULL`;
  assert.equal((await closeSignupForm(formId)).ok, true);
  const [byDate] = await client<{ closed_at: Date | null }[]>`
    SELECT closed_at FROM signup_form_rounds
    WHERE form_id = ${formId} AND archived_at IS NULL`;
  assert.equal(byDate?.closed_at?.getTime(), passed.getTime());
});

test("a save from a stale tab cannot put back a round changed elsewhere", async () => {
  const { openSignupForm, readSignupFormForAdmin, saveSignupForm } = await admin();
  const formId = await createDraft("stale");
  const loaded = (await readSignupFormForAdmin(formId))!.round!;
  const expectedRound = {
    closesAt: loaded.closesAt,
    id: loaded.id,
    label: loaded.label,
    seatLimit: loaded.seatLimit,
  };

  // The phone raises the limit; the laptop still has the old round.
  assert.equal(
    (
      await saveSignupForm(
        formId,
        settings("stale", {
          expectedRound,
          round: { closesAt: null, label: loaded.label, seatLimit: 15 },
        }),
      )
    ).ok,
    true,
  );
  const stale = await saveSignupForm(
    formId,
    settings("stale", {
      expectedRound,
      round: { closesAt: null, label: loaded.label, seatLimit: 12 },
      titleEn: "Form stale, typo fixed",
    }),
  );
  assert.deepEqual(stale, { details: undefined, error: "form_changed", ok: false });
  const [round] = await client<{ seat_limit: number | null }[]>`
    SELECT seat_limit FROM signup_form_rounds WHERE form_id = ${formId} AND archived_at IS NULL`;
  assert.equal(round?.seat_limit, 15);

  // A save from the current state goes through; an old client without it too.
  const fresh = (await readSignupFormForAdmin(formId))!.round!;
  assert.equal(
    (
      await saveSignupForm(
        formId,
        settings("stale", {
          expectedRound: { ...expectedRound, seatLimit: fresh.seatLimit },
          round: { closesAt: null, label: loaded.label, seatLimit: 15 },
        }),
      )
    ).ok,
    true,
  );
  assert.equal((await openSignupForm(formId)).ok, true);
});

test("the cards judge a passed closing date by the clock, not by the cached read", async () => {
  const { openSignupForm, saveSignupForm } = await admin();
  const { readPublishedSignupFormRounds, withSignupStates } =
    await import("@/db/signup-forms");
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${slug("clock")}, ${`prd_clock_${run}`}, ${slug("clock")}, 'course', 'Clock test', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  const binding = { kind: "product" as const, productId: product!.id };
  const formId = await createDraft("clock", binding);
  const closesAt = new Date(Date.now() + 60 * 60_000);
  assert.equal(
    (
      await saveSignupForm(
        formId,
        settings("clock", {
          binding,
          round: { closesAt, label: "Декабрь", seatLimit: null },
        }),
      )
    ).ok,
    true,
  );
  assert.equal((await openSignupForm(formId)).ok, true);
  // What the cache keeps is plain data, the same after a JSON round trip.
  const cached = JSON.parse(
    JSON.stringify(
      (await readPublishedSignupFormRounds()).filter(
        (form) => form.slug === slug("clock"),
      ),
    ),
  );
  assert.equal(withSignupStates(cached, new Date())[0]?.state, "open");
  assert.equal(
    withSignupStates(cached, new Date(closesAt.getTime() + 1000))[0]?.state,
    "closed",
  );
});

test("one purchase pays one seat: the buyer's email wins over a friend's handle", async () => {
  const { openSignupForm, readSignupAnswers } = await admin();
  const [product] = await client<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${slug("gift")}, ${`prd_gift_${run}`}, ${slug("gift")}, 'course', 'Gift test', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  const formId = await createDraft("gift", { kind: "product", productId: product!.id });
  assert.equal((await openSignupForm(formId)).ok, true);
  const buyer = await siteAnswer(formId, "buyer");
  const friend = await siteAnswer(formId, "friend");
  const alone = await siteAnswer(formId, "alone");
  const buy = (key: string, email: string, instagram: string) =>
    client`
      INSERT INTO purchases (payment_intent_id, product_id, customer_email_snapshot,
        customer_instagram_username_snapshot, amount_minor, currency, stripe_status, outcome,
        source, succeeded_at)
      VALUES (${`pi_${run}_${key}`}, ${product!.id}, ${email}, ${instagram}, 5000, 'pln',
        'succeeded', 'succeeded', 'stripe', now())`;
  // A gift: the buyer's own email, the friend's Instagram. Both signed up.
  await buy("gift", buyer.email, friend.instagram);
  // A gift for someone whose buyer did not sign up: the handle pays.
  await buy("present", `giver@${run}.test`, alone.instagram);

  const page = await readSignupAnswers(formId, buyer.roundId);
  const byName = new Map(page?.answers.map((answer) => [answer.fullName, answer]));
  assert.ok(byName.get("Person buyer")?.paidOnSiteAt instanceof Date);
  assert.equal(byName.get("Person friend")?.paidOnSiteAt, null);
  assert.ok(byName.get("Person alone")?.paidOnSiteAt instanceof Date);
  assert.equal(page?.round.paid, 2);

  await client`DELETE FROM purchases WHERE payment_intent_id IN (${`pi_${run}_gift`}, ${`pi_${run}_present`})`;
  await client`DELETE FROM signup_forms WHERE id = ${formId}`;
});

test("a row added by hand makes a client when it names a contact, a bare name does not", async () => {
  const { addSignupAnswerByHand } = await admin();
  const formId = await createDraft("hand-clients");
  const roundId = await currentRoundId(formId);
  const row = (fields: Partial<Parameters<typeof addSignupAnswerByHand>[2]>) =>
    addSignupAnswerByHand(formId, roundId, {
      country: null,
      email: null,
      fullName: "Someone",
      instagram: null,
      note: "",
      offerId: null,
      paid: false,
      telegram: null,
      ...fields,
    });
  const clientOfAnswer = async (answerId: string) => {
    const [found] = await client<
      { email: string | null; id: string | null; telegram: string | null }[]
    >`
      SELECT c.id, c.normalized_email AS email, c.telegram_username AS telegram
      FROM signup_answers a LEFT JOIN customers c ON c.id = a.customer_id
      WHERE a.id = ${answerId}`;
    return found;
  };

  const byEmail = await row({ email: `Hand.Email@${run}.test`, fullName: "By Email" });
  const byTelegram = await row({ fullName: "By Telegram", telegram: `@hand_${run}` });
  const bare = await row({ fullName: "Just a name" });
  assert.ok(byEmail.ok && byTelegram.ok && bare.ok);

  assert.equal((await clientOfAnswer(byEmail.answerId))?.email, `hand.email@${run}.test`);
  const telegramClient = await clientOfAnswer(byTelegram.answerId);
  assert.ok(telegramClient?.id);
  assert.equal(telegramClient.email, null);
  assert.equal(telegramClient.telegram, `@hand_${run}`);
  assert.equal((await clientOfAnswer(bare.answerId))?.id, null);
});

test("an answer gone by its date leaves its client the form, the round, the day and «оплачено»", async () => {
  const { deleteExpiredSignupAnswers } = await admin();
  const formId = await createDraft("trace");
  await client`UPDATE signup_forms SET published_at = '2026-01-01T00:00:00Z', title_ru = 'Импро' WHERE id = ${formId}`;
  await client`DELETE FROM signup_form_rounds WHERE form_id = ${formId}`;
  const [round] = await client<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at, closed_at)
    VALUES (${formId}, 'Январь', false, '2026-01-01T00:00:00Z', '2026-01-31T00:00:00Z')
    RETURNING id`;
  const [paidClient, unpaidClient] = await client<{ id: string }[]>`
    INSERT INTO customers (email, normalized_email)
    VALUES (${`trace-paid@${run}.test`}, ${`trace-paid@${run}.test`}),
           (${`trace-unpaid@${run}.test`}, ${`trace-unpaid@${run}.test`})
    RETURNING id`;
  await client`
    INSERT INTO signup_answers (form_id, round_id, source, full_name, customer_id, submitted_at, paid_marked_at)
    VALUES (${formId}, ${round!.id}, 'admin', 'Paid', ${paidClient!.id}, '2026-01-10T10:00:00Z', '2026-01-11T10:00:00Z'),
           (${formId}, ${round!.id}, 'admin', 'Unpaid', ${unpaidClient!.id}, '2026-01-12T10:00:00Z', NULL),
           (${formId}, ${round!.id}, 'admin', 'Nobody', NULL, '2026-01-13T10:00:00Z', NULL)`;

  const now = new Date("2027-02-01T03:00:00Z");
  // The night also reaches other files' rounds: only this form's rows are checked.
  await deleteExpiredSignupAnswers(now);
  const [left] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM signup_answers WHERE form_id = ${formId}`;
  assert.equal(left?.total, 0);

  const traces = await client<
    {
      customerId: string;
      formTitle: string;
      paid: boolean;
      round: string;
      submittedAt: Date;
    }[]
  >`
    SELECT customer_id AS "customerId", form_title AS "formTitle", round_label AS round,
      submitted_at AS "submittedAt", paid
    FROM customer_form_traces WHERE form_id = ${formId} ORDER BY submitted_at`;
  assert.deepEqual(
    traces.map((trace) => ({ ...trace, submittedAt: trace.submittedAt.toISOString() })),
    [
      {
        customerId: paidClient!.id,
        formTitle: "Импро",
        paid: true,
        round: "Январь",
        submittedAt: "2026-01-10T10:00:00.000Z",
      },
      {
        customerId: unpaidClient!.id,
        formTitle: "Импро",
        paid: false,
        round: "Январь",
        submittedAt: "2026-01-12T10:00:00.000Z",
      },
    ],
  );
  // A second night writes nothing twice.
  await deleteExpiredSignupAnswers(now);
  const [count] = await client<{ total: number }[]>`
    SELECT count(*)::int AS total FROM customer_form_traces WHERE form_id = ${formId}`;
  assert.equal(count?.total, 2);
});
