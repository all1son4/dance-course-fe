import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import postgres from "postgres";

import { getRequiredTestDatabaseUrl } from "../helpers/test-database";

/*
 * The sign-up forms schema (migration 0035) holds its own rules: one binding per
 * form and one form per product or place, one current round per form, no repeat
 * by email or Instagram inside a round, complete site answers, and no answer,
 * value or mark that points into another form. Every test runs in a transaction
 * that is rolled back, so nothing is left behind and parallel files never meet.
 */

const databaseUrl = getRequiredTestDatabaseUrl();
const client = postgres(databaseUrl, { max: 2, prepare: false, onnotice: () => {} });

after(async () => {
  await client.end();
});

type Tx = postgres.TransactionSql;

class Rollback extends Error {}

const inRolledBackTransaction = async (body: (tx: Tx) => Promise<void>) => {
  await assert.rejects(
    client.begin(async (tx) => {
      await body(tx);
      throw new Rollback();
    }),
    Rollback,
  );
};

const expectCode = async (
  tx: Tx,
  code: string,
  statement: (sp: Tx) => Promise<unknown>,
) => {
  await assert.rejects(
    tx.savepoint((sp) => statement(sp)),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, code);
      return true;
    },
  );
};

const slug = () => `test-${randomUUID().slice(0, 8)}`;

const insertForm = async (
  tx: Tx,
  values: { productId?: string | null; place?: string | null; slugValue?: string } = {},
) => {
  const [form] = await tx<{ id: string }[]>`
    INSERT INTO signup_forms (slug, title_en, product_id, place)
    VALUES (${values.slugValue ?? slug()}, 'Test form', ${values.productId ?? null}, ${values.place ?? null})
    RETURNING id`;
  assert.ok(form);
  return form.id;
};

const insertRound = async (tx: Tx, formId: string, label = "4.0") => {
  const [round] = await tx<{ id: string }[]>`
    INSERT INTO signup_form_rounds (form_id, label, is_open, opened_at)
    VALUES (${formId}, ${label}, true, now())
    RETURNING id`;
  assert.ok(round);
  return round.id;
};

const insertSiteAnswer = async (
  tx: Tx,
  formId: string,
  roundId: string,
  contacts: { email: string; instagram: string },
) => {
  const [answer] = await tx<{ id: string }[]>`
    INSERT INTO signup_answers (
      form_id, round_id, source, submission_key, full_name, email, normalized_email,
      instagram_username, locale, privacy_policy_version
    ) VALUES (
      ${formId}, ${roundId}, 'site', ${randomUUID()}, 'Test Person', ${contacts.email},
      ${contacts.email.toLowerCase()}, ${contacts.instagram}, 'en', 'privacy-policy-v2'
    )
    RETURNING id`;
  assert.ok(answer);
  return answer.id;
};

const insertProduct = async (tx: Tx) => {
  const code = `test-${randomUUID().slice(0, 8)}`;
  const [product] = await tx<{ id: string }[]>`
    INSERT INTO products (code, external_product_id, slug, type, title, description, description_keys)
    VALUES (${code}, ${`prd_${code}`}, ${code}, 'course', 'Test product', '[]'::jsonb, '[]'::jsonb)
    RETURNING id`;
  assert.ok(product);
  return product.id;
};

test("a form binds to one product or one place, and each is taken by one form", async () => {
  await inRolledBackTransaction(async (tx) => {
    const productId = await insertProduct(tx);
    await insertForm(tx, { productId });

    await expectCode(tx, "23505", (sp) => insertForm(sp, { productId }));
    await expectCode(tx, "23514", (sp) =>
      insertForm(sp, { productId: null, place: "somewhere-else" }),
    );

    const otherProductId = await insertProduct(tx);
    await expectCode(tx, "23514", (sp) =>
      insertForm(sp, { productId: otherProductId, place: "impro-room" }),
    );

    await insertForm(tx, { place: "offline-beginners" });
    await expectCode(tx, "23505", (sp) => insertForm(sp, { place: "offline-beginners" }));
  });
});

test("the address is a lowercase slug, and a published form needs its English description", async () => {
  await inRolledBackTransaction(async (tx) => {
    await expectCode(tx, "23514", (sp) =>
      insertForm(sp, { slugValue: "Online Group 4" }),
    );
    await expectCode(tx, "23514", (sp) => insertForm(sp, { slugValue: "-online" }));

    const formId = await insertForm(tx, { slugValue: slug() });
    await expectCode(
      tx,
      "23514",
      (sp) => sp`UPDATE signup_forms SET published_at = now() WHERE id = ${formId}`,
    );
    await tx`
      UPDATE signup_forms
      SET description_en = 'Regular online training.', published_at = now()
      WHERE id = ${formId}`;
  });
});

test("a form has exactly one current round, and an open round is never archived", async () => {
  await inRolledBackTransaction(async (tx) => {
    const formId = await insertForm(tx);
    const firstRound = await insertRound(tx, formId, "4.0");

    await expectCode(tx, "23505", (sp) => insertRound(sp, formId, "5.0"));
    await expectCode(
      tx,
      "23514",
      (sp) =>
        sp`UPDATE signup_form_rounds SET archived_at = now() WHERE id = ${firstRound}`,
    );
    await expectCode(
      tx,
      "23514",
      (sp) => sp`
        INSERT INTO signup_form_rounds (form_id, label, is_open)
        VALUES (${formId}, 'draft', true)`,
    );

    await tx`
      UPDATE signup_form_rounds
      SET is_open = false, closed_at = now(), archived_at = now()
      WHERE id = ${firstRound}`;
    await insertRound(tx, formId, "5.0");
    await expectCode(tx, "23505", (sp) => insertRound(sp, formId, "4.0"));
  });
});

test("a round refuses a repeat by email or Instagram, and a new round starts over", async () => {
  await inRolledBackTransaction(async (tx) => {
    const formId = await insertForm(tx);
    const roundId = await insertRound(tx, formId, "4.0");
    await insertSiteAnswer(tx, formId, roundId, {
      email: "person@example.com",
      instagram: "person.dance",
    });

    await expectCode(tx, "23505", (sp) =>
      insertSiteAnswer(sp, formId, roundId, {
        email: "person@example.com",
        instagram: "someone.else",
      }),
    );
    await expectCode(tx, "23505", (sp) =>
      insertSiteAnswer(sp, formId, roundId, {
        email: "another@example.com",
        instagram: "person.dance",
      }),
    );

    await tx`
      UPDATE signup_form_rounds
      SET is_open = false, closed_at = now(), archived_at = now()
      WHERE id = ${roundId}`;
    const nextRound = await insertRound(tx, formId, "5.0");
    await insertSiteAnswer(tx, formId, nextRound, {
      email: "person@example.com",
      instagram: "person.dance",
    });
  });
});

test("a site answer carries its contacts, language and policy version; a hand-added row may not", async () => {
  await inRolledBackTransaction(async (tx) => {
    const formId = await insertForm(tx);
    const roundId = await insertRound(tx, formId);

    await expectCode(
      tx,
      "23514",
      (sp) => sp`
        INSERT INTO signup_answers (form_id, round_id, source, submission_key, full_name, locale, privacy_policy_version)
        VALUES (${formId}, ${roundId}, 'site', ${randomUUID()}, 'No Contacts', 'en', 'privacy-policy-v2')`,
    );
    await expectCode(tx, "23514", (sp) =>
      insertSiteAnswer(sp, formId, roundId, {
        email: "upper@example.com",
        instagram: "Not Normalized",
      }),
    );

    await tx`
      INSERT INTO signup_answers (form_id, round_id, source, full_name, instagram_username, note)
      VALUES (${formId}, ${roundId}, 'admin', 'Added By Hand', 'from.direct', 'signed up in DMs')`;
  });
});

test("answers, values and marks stay inside their own form", async () => {
  await inRolledBackTransaction(async (tx) => {
    const formId = await insertForm(tx);
    const otherFormId = await insertForm(tx);
    const roundId = await insertRound(tx, formId);
    const otherRoundId = await insertRound(tx, otherFormId);

    await expectCode(tx, "23503", (sp) =>
      insertSiteAnswer(sp, formId, otherRoundId, {
        email: "cross@example.com",
        instagram: "cross.round",
      }),
    );

    const answerId = await insertSiteAnswer(tx, formId, roundId, {
      email: "inside@example.com",
      instagram: "inside.form",
    });
    const [ownQuestion] = await tx<{ id: string }[]>`
      INSERT INTO signup_form_questions (form_id, position, kind, label_en, options)
      VALUES (${formId}, 0, 'multi_choice', 'What interests you?',
        '[{"code":"tech","labels":{"en":"Technique"}},{"code":"choreo","labels":{"en":"Choreography"}}]'::jsonb)
      RETURNING id`;
    assert.ok(ownQuestion);
    const [otherQuestion] = await tx<{ id: string }[]>`
      INSERT INTO signup_form_questions (form_id, position, kind, label_en)
      VALUES (${otherFormId}, 0, 'short_text', 'Other form question')
      RETURNING id`;
    assert.ok(otherQuestion);

    await tx`
      INSERT INTO signup_answer_values (answer_id, question_id, form_id, option_codes)
      VALUES (${answerId}, ${ownQuestion.id}, ${formId}, ${["tech", "choreo"]})`;
    await expectCode(
      tx,
      "23503",
      (sp) => sp`
        INSERT INTO signup_answer_values (answer_id, question_id, form_id, text_value)
        VALUES (${answerId}, ${otherQuestion.id}, ${formId}, 'wrong form')`,
    );

    const [otherMark] = await tx<{ id: string }[]>`
      INSERT INTO signup_form_marks (form_id, label, position)
      VALUES (${otherFormId}, 'Связалась', 0)
      RETURNING id`;
    assert.ok(otherMark);
    await expectCode(
      tx,
      "23503",
      (sp) => sp`
        INSERT INTO signup_answer_marks (answer_id, mark_id, form_id)
        VALUES (${answerId}, ${otherMark.id}, ${formId})`,
    );
  });
});

test("question options match the kind, and a value is either text or chosen codes", async () => {
  await inRolledBackTransaction(async (tx) => {
    const formId = await insertForm(tx);
    const roundId = await insertRound(tx, formId);
    const answerId = await insertSiteAnswer(tx, formId, roundId, {
      email: "values@example.com",
      instagram: "values.check",
    });

    await expectCode(
      tx,
      "23514",
      (sp) => sp`
        INSERT INTO signup_form_questions (form_id, position, kind, label_en)
        VALUES (${formId}, 0, 'single_choice', 'No options')`,
    );
    await expectCode(
      tx,
      "23514",
      (sp) => sp`
        INSERT INTO signup_form_questions (form_id, position, kind, label_en, options)
        VALUES (${formId}, 0, 'long_text', 'Text with options', '[{"code":"a","labels":{"en":"A"}}]'::jsonb)`,
    );

    const [question] = await tx<{ id: string }[]>`
      INSERT INTO signup_form_questions (form_id, position, kind, label_en)
      VALUES (${formId}, 0, 'long_text', 'Tell me about yourself')
      RETURNING id`;
    assert.ok(question);
    await expectCode(
      tx,
      "23514",
      (sp) => sp`
        INSERT INTO signup_answer_values (answer_id, question_id, form_id)
        VALUES (${answerId}, ${question.id}, ${formId})`,
    );
    await expectCode(
      tx,
      "23514",
      (sp) => sp`
        INSERT INTO signup_answer_values (answer_id, question_id, form_id, text_value, option_codes)
        VALUES (${answerId}, ${question.id}, ${formId}, 'both', ${["a"]})`,
    );
    await tx`
      INSERT INTO signup_answer_values (answer_id, question_id, form_id, text_value)
      VALUES (${answerId}, ${question.id}, ${formId}, 'Dancing for myself for three years.')`;
  });
});

test("deleting a form removes its rounds, questions, answers, values and marks", async () => {
  await inRolledBackTransaction(async (tx) => {
    const formId = await insertForm(tx);
    const roundId = await insertRound(tx, formId);
    const answerId = await insertSiteAnswer(tx, formId, roundId, {
      email: "cascade@example.com",
      instagram: "cascade.check",
    });
    const [question] = await tx<{ id: string }[]>`
      INSERT INTO signup_form_questions (form_id, position, kind, label_en)
      VALUES (${formId}, 0, 'short_text', 'Goal')
      RETURNING id`;
    assert.ok(question);
    const [mark] = await tx<{ id: string }[]>`
      INSERT INTO signup_form_marks (form_id, label, position)
      VALUES (${formId}, 'В чате', 0)
      RETURNING id`;
    assert.ok(mark);
    await tx`
      INSERT INTO signup_answer_values (answer_id, question_id, form_id, text_value)
      VALUES (${answerId}, ${question.id}, ${formId}, 'Get back in shape')`;
    await tx`
      INSERT INTO signup_answer_marks (answer_id, mark_id, form_id)
      VALUES (${answerId}, ${mark.id}, ${formId})`;

    await tx`DELETE FROM signup_forms WHERE id = ${formId}`;

    const [left] = await tx<{ total: number }[]>`
      SELECT (
        (SELECT count(*) FROM signup_form_rounds WHERE form_id = ${formId})
        + (SELECT count(*) FROM signup_form_questions WHERE form_id = ${formId})
        + (SELECT count(*) FROM signup_answers WHERE form_id = ${formId})
        + (SELECT count(*) FROM signup_answer_values WHERE form_id = ${formId})
        + (SELECT count(*) FROM signup_form_marks WHERE form_id = ${formId})
        + (SELECT count(*) FROM signup_answer_marks WHERE form_id = ${formId})
      )::int AS total`;
    assert.ok(left);
    assert.equal(left.total, 0);
  });
});
