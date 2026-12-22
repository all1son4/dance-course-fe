import { and, asc, count, desc, eq, ilike, inArray, isNull, max, sql } from "drizzle-orm";

import { SELLABLE_PRODUCTS } from "@/constants/sellable-products";
import { escapeLikePattern, toAdminSearchTokens } from "@/lib/admin/search-tokens";
import type {
  SignupAnswerPatch,
  SignupBindingInput,
  SignupFormCreateInput,
  SignupFormSettingsInput,
  SignupManualAnswerInput,
  SignupQuestionDraft,
} from "@/lib/signup-forms/admin-input";
import { isRoundTakingAnswers } from "@/lib/signup-forms/form-state";
import { SIGNUP_ANSWERS_RETENTION_MONTHS } from "@/lib/signup-forms/retention";
import {
  type SignupRoundLabelKind,
  suggestFirstRoundLabel,
  suggestNextRoundLabel,
} from "@/lib/signup-forms/round-label";

import { getDatabase } from "./client";
import { ensureClientForAnswer } from "./client-from-answer";
import {
  customerFormTraces,
  onlineGroupCampaigns,
  productOffers,
  products,
  purchases,
  signupAnswerMarks,
  signupAnswers,
  signupAnswerValues,
  signupFormMarks,
  type SignupFormPlace,
  signupFormQuestions,
  signupFormRounds,
  signupForms,
} from "./schema";
import {
  signupAnswerIsPaid,
  signupAnswerOffsitePaidAt,
  signupAnswerSitePaidAt,
} from "./signup-forms";
import type { DatabaseTransaction } from "./transaction";

/*
 * The admin side of the sign-up forms: the list, the editor, the questions and
 * marks, the round's open/close/next, and the answers table. The public side
 * (readSignupFormPage, submitSignupAnswer) stays in `./signup-forms`.
 *
 * A seat is a paid answer: the admin's «оплачено» tick or a site
 * purchase of the bound product after the round opened — the same rule the
 * public page counts with. Every change to a form locks its row first, so two
 * saves never interleave, and a refusal comes back as an error code the admin
 * turns into a sentence.
 */

const ONLINE_GROUP_PRODUCT_CODE = SELLABLE_PRODUCTS["online-group-anna-strok"].code;

export type SignupAdminResult<T = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string; details?: Record<string, number | string | null> };

const refuse = (
  error: string,
  details?: Record<string, number | string | null>,
): { ok: false; error: string; details?: Record<string, number | string | null> } => ({
  details,
  error,
  ok: false,
});

const UNIQUE_ERRORS: Record<string, string> = {
  signup_answers_round_email_idx: "answer_duplicate",
  signup_answers_round_instagram_idx: "answer_duplicate",
  signup_form_marks_form_label_idx: "mark_label_taken",
  signup_form_rounds_form_label_idx: "round_label_taken",
  signup_forms_place_idx: "binding_taken",
  signup_forms_product_idx: "binding_taken",
  signup_forms_slug_idx: "slug_taken",
};

/* A row removed in another tab between the check and the write. */
const FOREIGN_KEY_ERRORS: Record<string, string> = {
  signup_answer_marks_answer_fk: "not_found",
  signup_answer_marks_mark_fk: "mark_not_found",
};

/** The error code for a refused unique index or foreign key, or null for any other failure. */
const constraintError = (error: unknown) => {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const candidate = current as Error & { code?: unknown; constraint_name?: unknown };
    if (typeof candidate.constraint_name === "string") {
      if (candidate.code === "23505")
        return UNIQUE_ERRORS[candidate.constraint_name] ?? null;
      if (candidate.code === "23503") {
        return FOREIGN_KEY_ERRORS[candidate.constraint_name] ?? null;
      }
    }
    current = current.cause;
  }
  return null;
};

/** Runs a write; a refused unique index or foreign key becomes its error code instead of a throw. */
const withUniqueRefusals = async <T>(
  write: () => Promise<SignupAdminResult<T>>,
): Promise<SignupAdminResult<T>> => {
  try {
    return await write();
  } catch (error) {
    const code = constraintError(error);
    if (code) return refuse(code);
    throw error;
  }
};

/* ---------- Reading ---------- */

export type SignupBindingView =
  | { kind: "none" }
  | { kind: "product"; productCode: string; productId: string; title: string }
  | { kind: "place"; place: SignupFormPlace };

/**
 * Where a form is in its life, as the admin says it: never opened, taking
 * answers, every seat paid, past its date, or closed by hand.
 */
export type SignupFormPhase = "closed" | "draft" | "ended" | "full" | "open";

export type SignupRoundView = {
  answers: number;
  closesAt: Date | null;
  id: string;
  isOpen: boolean;
  label: string;
  openedAt: Date | null;
  paid: number;
  seatLimit: number | null;
};

export type SignupFormSummary = {
  binding: SignupBindingView;
  id: string;
  phase: SignupFormPhase;
  publishedAt: Date | null;
  round: SignupRoundView | null;
  slug: string;
  titleEn: string;
  titleRu: string | null;
};

type FormRow = typeof signupForms.$inferSelect;
type RoundRow = typeof signupFormRounds.$inferSelect;
export type SignupQuestionRow = typeof signupFormQuestions.$inferSelect;
export type SignupMarkRow = typeof signupFormMarks.$inferSelect;

const phaseOf = (
  form: Pick<FormRow, "publishedAt">,
  round: Pick<RoundRow, "closesAt" | "isOpen" | "seatLimit"> | null,
  paid: number,
  now: Date,
): SignupFormPhase => {
  if (!form.publishedAt) return "draft";
  if (!round || !round.isOpen) return "closed";
  if (!isRoundTakingAnswers(round, now)) return "ended";
  if (round.seatLimit !== null && paid >= round.seatLimit) return "full";
  return "open";
};

type Executor = Pick<ReturnType<typeof getDatabase>, "select">;

/** Answers in a round, and how many of them are paid. */
const countRound = async (
  executor: Executor,
  round: Pick<RoundRow, "archivedAt" | "id" | "openedAt">,
  productId: string | null,
) => {
  const paid = signupAnswerIsPaid({
    archivedAt: round.archivedAt,
    openedAt: round.openedAt,
    productId,
  });
  const [row] = await executor
    .select({
      answers: count(),
      paid: sql<number>`cast(count(*) filter (where ${paid}) as int)`,
    })
    .from(signupAnswers)
    .where(eq(signupAnswers.roundId, round.id));
  return { answers: row?.answers ?? 0, paid: row?.paid ?? 0 };
};

const toRoundView = (round: RoundRow, counts: { answers: number; paid: number }) => ({
  answers: counts.answers,
  closesAt: round.closesAt,
  id: round.id,
  isOpen: round.isOpen,
  label: round.label,
  openedAt: round.openedAt,
  paid: counts.paid,
  seatLimit: round.seatLimit,
});

const toBinding = (
  form: Pick<FormRow, "place" | "productId">,
  product: { code: string; title: string } | null,
): SignupBindingView =>
  form.productId && product
    ? {
        kind: "product",
        productCode: product.code,
        productId: form.productId,
        title: product.title,
      }
    : form.place
      ? { kind: "place", place: form.place }
      : { kind: "none" };

const currentRound = (executor: Executor, formId: string) =>
  executor
    .select()
    .from(signupFormRounds)
    .where(and(eq(signupFormRounds.formId, formId), isNull(signupFormRounds.archivedAt)))
    .limit(1)
    .then((rows) => rows[0] ?? null);

export async function listSignupFormsForAdmin(
  now = new Date(),
): Promise<SignupFormSummary[]> {
  const database = getDatabase();
  const rows = await database
    .select({
      form: signupForms,
      productCode: products.code,
      productTitle: products.title,
    })
    .from(signupForms)
    .leftJoin(products, eq(products.id, signupForms.productId))
    .orderBy(desc(signupForms.createdAt));
  if (rows.length === 0) return [];

  const rounds = await database
    .select()
    .from(signupFormRounds)
    .where(
      and(
        inArray(
          signupFormRounds.formId,
          rows.map((row) => row.form.id),
        ),
        isNull(signupFormRounds.archivedAt),
      ),
    );
  const roundByForm = new Map(rounds.map((round) => [round.formId, round]));

  return Promise.all(
    rows.map(async ({ form, productCode, productTitle }) => {
      const round = roundByForm.get(form.id) ?? null;
      const counts = round
        ? await countRound(database, round, form.productId)
        : { answers: 0, paid: 0 };
      return {
        binding: toBinding(
          form,
          productCode && productTitle ? { code: productCode, title: productTitle } : null,
        ),
        id: form.id,
        phase: phaseOf(form, round, counts.paid, now),
        publishedAt: form.publishedAt,
        round: round ? toRoundView(round, counts) : null,
        slug: form.slug,
        titleEn: form.titleEn,
        titleRu: form.titleRu,
      };
    }),
  );
}

const roundLabelKind = (binding: SignupBindingView): SignupRoundLabelKind =>
  binding.kind === "product" && binding.productCode === ONLINE_GROUP_PRODUCT_CODE
    ? "online-group"
    : binding.kind === "place"
      ? "place"
      : "other";

const newestCohortTitle = (executor: Executor) =>
  executor
    .select({ title: onlineGroupCampaigns.title })
    .from(onlineGroupCampaigns)
    .orderBy(desc(onlineGroupCampaigns.startsAt))
    .limit(1)
    .then((rows) => rows[0]?.title ?? null);

export type SignupFormDetail = SignupFormSummary & {
  asksCountry: boolean;
  asksTelegram: boolean;
  descriptionEn: string;
  descriptionPl: string | null;
  descriptionRu: string | null;
  /** Answers in any round: the address and the binding no longer change. */
  hasAnswers: boolean;
  marks: SignupMarkRow[];
  /** The name «Новый набор» offers. */
  nextRoundLabel: string;
  questions: SignupQuestionRow[];
  titlePl: string | null;
};

export async function readSignupFormForAdmin(
  formId: string,
  now = new Date(),
): Promise<SignupFormDetail | null> {
  const database = getDatabase();
  const [row] = await database
    .select({
      form: signupForms,
      productCode: products.code,
      productTitle: products.title,
    })
    .from(signupForms)
    .leftJoin(products, eq(products.id, signupForms.productId))
    .where(eq(signupForms.id, formId))
    .limit(1);
  if (!row) return null;
  const { form } = row;

  const [round, questions, marks, [answered], cohortTitle, roundLabels] =
    await Promise.all([
      currentRound(database, form.id),
      database
        .select()
        .from(signupFormQuestions)
        .where(
          and(
            eq(signupFormQuestions.formId, form.id),
            isNull(signupFormQuestions.retiredAt),
          ),
        )
        .orderBy(asc(signupFormQuestions.position), asc(signupFormQuestions.createdAt)),
      database
        .select()
        .from(signupFormMarks)
        .where(eq(signupFormMarks.formId, form.id))
        .orderBy(asc(signupFormMarks.position), asc(signupFormMarks.createdAt)),
      database
        .select({ id: signupAnswers.id })
        .from(signupAnswers)
        .where(eq(signupAnswers.formId, form.id))
        .limit(1),
      newestCohortTitle(database),
      database
        .select({ label: signupFormRounds.label })
        .from(signupFormRounds)
        .where(eq(signupFormRounds.formId, form.id)),
    ]);
  const counts = round
    ? await countRound(database, round, form.productId)
    : { answers: 0, paid: 0 };
  const binding = toBinding(
    form,
    row.productCode && row.productTitle
      ? { code: row.productCode, title: row.productTitle }
      : null,
  );

  return {
    asksCountry: form.asksCountry,
    asksTelegram: form.asksTelegram,
    binding,
    descriptionEn: form.descriptionEn,
    descriptionPl: form.descriptionPl,
    descriptionRu: form.descriptionRu,
    hasAnswers: Boolean(answered),
    id: form.id,
    marks,
    nextRoundLabel: suggestNextRoundLabel({
      kind: roundLabelKind(binding),
      newestCohortTitle: cohortTitle,
      now,
      previousLabel: round?.label ?? "",
      takenLabels: roundLabels.map((row) => row.label),
    }),
    phase: phaseOf(form, round, counts.paid, now),
    publishedAt: form.publishedAt,
    questions,
    round: round ? toRoundView(round, counts) : null,
    slug: form.slug,
    titleEn: form.titleEn,
    titlePl: form.titlePl,
    titleRu: form.titleRu,
  };
}

export type SignupBindingOptions = {
  places: Array<{ place: SignupFormPlace; takenByFormId: string | null }>;
  products: Array<{ id: string; takenByFormId: string | null; title: string }>;
};

/** What a form can be bound to, and which bindings another form already holds. */
export async function readSignupBindingOptions(): Promise<SignupBindingOptions> {
  const database = getDatabase();
  const [catalogue, forms] = await Promise.all([
    database
      .select({ id: products.id, title: products.title })
      .from(products)
      .where(eq(products.isActive, true))
      .orderBy(asc(products.title)),
    database
      .select({
        id: signupForms.id,
        place: signupForms.place,
        productId: signupForms.productId,
      })
      .from(signupForms),
  ]);
  const formOfProduct = new Map(
    forms.filter((form) => form.productId).map((form) => [form.productId!, form.id]),
  );
  const formOfPlace = new Map(
    forms.filter((form) => form.place).map((form) => [form.place!, form.id]),
  );
  return {
    places: (["offline-beginners", "impro-room"] as const).map((place) => ({
      place,
      takenByFormId: formOfPlace.get(place) ?? null,
    })),
    products: catalogue.map((product) => ({
      id: product.id,
      takenByFormId: formOfProduct.get(product.id) ?? null,
      title: product.title,
    })),
  };
}

/* ---------- The form ---------- */

const bindingColumns = (binding: SignupBindingInput) => ({
  place: binding.kind === "place" ? binding.place : null,
  productId: binding.kind === "product" ? binding.productId : null,
});

const productExists = async (tx: DatabaseTransaction, productId: string) => {
  const [row] = await tx
    .select({ code: products.code, title: products.title })
    .from(products)
    .where(and(eq(products.id, productId), eq(products.isActive, true)))
    .limit(1);
  return row ?? null;
};

/** Locks the form and its current round: every change below starts here. */
const lockForm = async (tx: DatabaseTransaction, formId: string) => {
  const [form] = await tx
    .select()
    .from(signupForms)
    .where(eq(signupForms.id, formId))
    .for("update");
  if (!form) return null;
  const [round] = await tx
    .select()
    .from(signupFormRounds)
    .where(and(eq(signupFormRounds.formId, formId), isNull(signupFormRounds.archivedAt)))
    .for("update");
  return { form, round: round ?? null };
};

const formHasAnswers = async (tx: DatabaseTransaction, formId: string) => {
  const [row] = await tx
    .select({ id: signupAnswers.id })
    .from(signupAnswers)
    .where(eq(signupAnswers.formId, formId))
    .limit(1);
  return Boolean(row);
};

/** A new form is a draft with its first round, closed and named by its binding. */
export async function createSignupForm(
  input: SignupFormCreateInput,
  now = new Date(),
): Promise<SignupAdminResult<{ formId: string }>> {
  return withUniqueRefusals(() =>
    getDatabase().transaction(async (tx) => {
      let binding: SignupBindingView =
        input.binding.kind === "place"
          ? { kind: "place", place: input.binding.place }
          : { kind: "none" };
      if (input.binding.kind === "product") {
        const product = await productExists(tx, input.binding.productId);
        if (!product) return refuse("binding_invalid");
        binding = {
          kind: "product",
          productCode: product.code,
          productId: input.binding.productId,
          title: product.title,
        };
      }
      const [form] = await tx
        .insert(signupForms)
        .values({
          ...bindingColumns(input.binding),
          slug: input.slug,
          titleEn: input.titleEn,
        })
        .returning({ id: signupForms.id });
      await tx.insert(signupFormRounds).values({
        formId: form!.id,
        label: suggestFirstRoundLabel({
          kind: roundLabelKind(binding),
          newestCohortTitle: await newestCohortTitle(tx),
          now,
        }),
      });
      return { formId: form!.id, ok: true as const };
    }),
  );
}

const sameBinding = (form: FormRow, binding: SignupBindingInput) => {
  const columns = bindingColumns(binding);
  return form.productId === columns.productId && form.place === columns.place;
};

/**
 * The editor's «Сохранить»: texts, address, binding, the Telegram/country fields
 * and the current round's name, end and seat limit. The address and binding stay
 * once anyone has answered; the fields stay while the round is open.
 */
export async function saveSignupForm(
  formId: string,
  input: SignupFormSettingsInput,
  now = new Date(),
): Promise<SignupAdminResult> {
  return withUniqueRefusals(() =>
    getDatabase().transaction(async (tx) => {
      const locked = await lockForm(tx, formId);
      if (!locked) return refuse("not_found");
      const { form, round } = locked;

      // The editor sends the round it loaded: a save from a stale tab or the
      // phone must not put back a seat limit or a date changed elsewhere.
      const expected = input.expectedRound;
      if (
        expected &&
        round &&
        (expected.id !== round.id ||
          expected.label !== round.label ||
          expected.seatLimit !== round.seatLimit ||
          (expected.closesAt?.getTime() ?? null) !== (round.closesAt?.getTime() ?? null))
      ) {
        return refuse("form_changed");
      }
      const bindingChanged = !sameBinding(form, input.binding);
      if (form.slug !== input.slug || bindingChanged) {
        if (await formHasAnswers(tx, formId)) {
          return refuse(form.slug !== input.slug ? "slug_locked" : "binding_locked");
        }
      }
      if (
        round &&
        isRoundTakingAnswers(round, now) &&
        (form.asksTelegram !== input.asksTelegram ||
          form.asksCountry !== input.asksCountry)
      ) {
        return refuse("fields_locked");
      }
      if (form.publishedAt && !input.descriptionEn) return refuse("description_required");
      // A new closing date in the past is a slip (a wrong year): it would close the
      // round at once and start the 12-month clock on its answers back then.
      const closesAt = input.round.closesAt;
      if (
        closesAt &&
        closesAt.getTime() <= now.getTime() &&
        closesAt.getTime() !== round?.closesAt?.getTime()
      ) {
        return refuse("closes_at_in_past");
      }
      if (bindingChanged && input.binding.kind === "product") {
        if (!(await productExists(tx, input.binding.productId))) {
          return refuse("binding_invalid");
        }
      }

      await tx
        .update(signupForms)
        .set({
          ...bindingColumns(input.binding),
          asksCountry: input.asksCountry,
          asksTelegram: input.asksTelegram,
          descriptionEn: input.descriptionEn,
          descriptionPl: input.descriptionPl,
          descriptionRu: input.descriptionRu,
          slug: input.slug,
          titleEn: input.titleEn,
          titlePl: input.titlePl,
          titleRu: input.titleRu,
        })
        .where(eq(signupForms.id, formId));
      if (round) {
        // A round that closed by its date stays closed when the date moves on:
        // «Сохранить» never reopens sign-up, «Открыть запись» does. Its close
        // moment is the date that passed, where its answers' 12 months start.
        const endedByDate =
          round.isOpen &&
          !isRoundTakingAnswers(round, now) &&
          (input.round.closesAt?.getTime() ?? null) !== round.closesAt?.getTime();
        await tx
          .update(signupFormRounds)
          .set({
            closesAt: input.round.closesAt,
            label: input.round.label,
            seatLimit: input.round.seatLimit,
            ...(endedByDate
              ? { closedAt: round.closedAt ?? round.closesAt, isOpen: false }
              : {}),
          })
          .where(eq(signupFormRounds.id, round.id));
      }
      return { ok: true as const };
    }),
  );
}

/**
 * «Открыть запись»: the first opening publishes the form. A round past its date
 * or with every seat paid is refused; `raiseSeatLimitTo` is the dialog's «Поднять
 * и открыть». The opening moment stays the first one, so a site purchase made
 * while the round was closed by hand still pays a seat.
 */
export async function openSignupForm(
  formId: string,
  {
    now = new Date(),
    raiseSeatLimitTo = null,
  }: { now?: Date; raiseSeatLimitTo?: number | null } = {},
): Promise<SignupAdminResult> {
  return getDatabase().transaction(async (tx) => {
    const locked = await lockForm(tx, formId);
    if (!locked || !locked.round) return refuse("not_found");
    const { form, round } = locked;
    if (!form.descriptionEn.trim()) return refuse("description_required");
    if (round.closesAt && round.closesAt.getTime() <= now.getTime()) {
      return refuse("closes_at_passed");
    }

    const seatLimit = raiseSeatLimitTo ?? round.seatLimit;
    const openedAt = round.openedAt ?? now;
    const { paid } = await countRound(
      tx,
      { archivedAt: round.archivedAt, id: round.id, openedAt },
      form.productId,
    );
    if (seatLimit !== null && paid >= seatLimit) {
      return refuse("seats_full", { paid, seatLimit });
    }

    if (!form.publishedAt) {
      await tx
        .update(signupForms)
        .set({ publishedAt: now })
        .where(eq(signupForms.id, formId));
    }
    await tx
      .update(signupFormRounds)
      .set({ closedAt: null, isOpen: true, openedAt, seatLimit })
      .where(eq(signupFormRounds.id, round.id));
    return { ok: true as const };
  });
}

export async function closeSignupForm(
  formId: string,
  now = new Date(),
): Promise<SignupAdminResult> {
  return getDatabase().transaction(async (tx) => {
    const locked = await lockForm(tx, formId);
    if (!locked || !locked.round) return refuse("not_found");
    // Closing a closed round (a second tab, a double click) keeps the first moment,
    // which is where its answers' 12 months start.
    if (!locked.round.isOpen) return { ok: true as const };
    const { closesAt } = locked.round;
    await tx
      .update(signupFormRounds)
      .set({
        // A round past its date was closed by that date, not by this click.
        closedAt: closesAt && closesAt.getTime() <= now.getTime() ? closesAt : now,
        isOpen: false,
      })
      .where(eq(signupFormRounds.id, locked.round.id));
    return { ok: true as const };
  });
}

/**
 * «Новый набор»: the current round goes to the form's archive with its answers, and a
 * new closed round starts with the same seat limit and no end date, so the seat count
 * and the repeat guard begin again. The admin sets the date and opens it.
 */
export async function startNextSignupRound(
  formId: string,
  label: string,
  now = new Date(),
): Promise<SignupAdminResult> {
  return withUniqueRefusals(() =>
    getDatabase().transaction(async (tx) => {
      const locked = await lockForm(tx, formId);
      if (!locked || !locked.round) return refuse("not_found");
      const { round } = locked;
      await tx
        .update(signupFormRounds)
        .set({
          archivedAt: now,
          closedAt: round.closedAt ?? now,
          isOpen: false,
        })
        .where(eq(signupFormRounds.id, round.id));
      await tx
        .insert(signupFormRounds)
        .values({ formId, label, seatLimit: round.seatLimit });
      return { ok: true as const };
    }),
  );
}

/** Only a form nobody has answered can be deleted; answers leave by retention. */
export async function deleteSignupForm(formId: string): Promise<SignupAdminResult> {
  return getDatabase().transaction(async (tx) => {
    const locked = await lockForm(tx, formId);
    if (!locked) return refuse("not_found");
    if (await formHasAnswers(tx, formId)) return refuse("form_has_answers");
    await tx.delete(signupForms).where(eq(signupForms.id, formId));
    return { ok: true as const };
  });
}

/* ---------- Questions ---------- */

/** Questions change only while the round is closed. */
const lockFormForQuestions = async (tx: DatabaseTransaction, formId: string) => {
  const locked = await lockForm(tx, formId);
  if (!locked) return refuse("not_found");
  if (locked.round && isRoundTakingAnswers(locked.round, new Date())) {
    return refuse("questions_locked");
  }
  return null;
};

const questionHasAnswers = async (tx: DatabaseTransaction, questionId: string) => {
  const [row] = await tx
    .select({ questionId: signupAnswerValues.questionId })
    .from(signupAnswerValues)
    .where(eq(signupAnswerValues.questionId, questionId))
    .limit(1);
  return Boolean(row);
};

const questionValues = (draft: SignupQuestionDraft) => ({
  isRequired: draft.isRequired,
  kind: draft.kind,
  labelEn: draft.labelEn,
  labelPl: draft.labelPl,
  labelRu: draft.labelRu,
  options: draft.options,
});

export async function addSignupQuestion(
  formId: string,
  draft: SignupQuestionDraft,
): Promise<SignupAdminResult<{ questionId: string }>> {
  return getDatabase().transaction(async (tx) => {
    const refused = await lockFormForQuestions(tx, formId);
    if (refused) return refused;
    const [last] = await tx
      .select({ position: max(signupFormQuestions.position) })
      .from(signupFormQuestions)
      .where(eq(signupFormQuestions.formId, formId));
    const [question] = await tx
      .insert(signupFormQuestions)
      .values({ ...questionValues(draft), formId, position: (last?.position ?? -1) + 1 })
      .returning({ id: signupFormQuestions.id });
    return { ok: true as const, questionId: question!.id };
  });
}

/**
 * A question nobody answered is edited in place. One with answers is retired and
 * a new row takes its place, so the answers keep the wording they were given to.
 */
export async function editSignupQuestion(
  formId: string,
  questionId: string,
  draft: SignupQuestionDraft,
  now = new Date(),
): Promise<SignupAdminResult<{ questionId: string }>> {
  return getDatabase().transaction(async (tx) => {
    const refused = await lockFormForQuestions(tx, formId);
    if (refused) return refused;
    const [question] = await tx
      .select()
      .from(signupFormQuestions)
      .where(
        and(
          eq(signupFormQuestions.id, questionId),
          eq(signupFormQuestions.formId, formId),
          isNull(signupFormQuestions.retiredAt),
        ),
      )
      .limit(1);
    if (!question) return refuse("not_found");

    if (!(await questionHasAnswers(tx, questionId))) {
      await tx
        .update(signupFormQuestions)
        .set(questionValues(draft))
        .where(eq(signupFormQuestions.id, questionId));
      return { ok: true as const, questionId };
    }

    await tx
      .update(signupFormQuestions)
      .set({ retiredAt: now })
      .where(eq(signupFormQuestions.id, questionId));
    const [fresh] = await tx
      .insert(signupFormQuestions)
      .values({ ...questionValues(draft), formId, position: question.position })
      .returning({ id: signupFormQuestions.id });
    return { ok: true as const, questionId: fresh!.id };
  });
}

/** Removing a question with answers only retires it: the answers keep it. */
export async function removeSignupQuestion(
  formId: string,
  questionId: string,
  now = new Date(),
): Promise<SignupAdminResult> {
  return getDatabase().transaction(async (tx) => {
    const refused = await lockFormForQuestions(tx, formId);
    if (refused) return refused;
    const where = and(
      eq(signupFormQuestions.id, questionId),
      eq(signupFormQuestions.formId, formId),
      isNull(signupFormQuestions.retiredAt),
    );
    const removed = (await questionHasAnswers(tx, questionId))
      ? await tx
          .update(signupFormQuestions)
          .set({ retiredAt: now })
          .where(where)
          .returning({ id: signupFormQuestions.id })
      : await tx
          .delete(signupFormQuestions)
          .where(where)
          .returning({ id: signupFormQuestions.id });
    return removed.length > 0 ? { ok: true as const } : refuse("not_found");
  });
}

/* ---------- Marks ---------- */

export async function addSignupMark(
  formId: string,
  label: string,
): Promise<SignupAdminResult<{ markId: string }>> {
  return withUniqueRefusals(() =>
    getDatabase().transaction(async (tx) => {
      const locked = await lockForm(tx, formId);
      if (!locked) return refuse("not_found");
      // Positions only grow: a mark keeps its tone after another one is removed.
      const [last] = await tx
        .select({ position: max(signupFormMarks.position) })
        .from(signupFormMarks)
        .where(eq(signupFormMarks.formId, formId));
      const [mark] = await tx
        .insert(signupFormMarks)
        .values({ formId, label, position: (last?.position ?? -1) + 1 })
        .returning({ id: signupFormMarks.id });
      return { markId: mark!.id, ok: true as const };
    }),
  );
}

export async function removeSignupMark(
  formId: string,
  markId: string,
): Promise<SignupAdminResult> {
  const removed = await getDatabase()
    .delete(signupFormMarks)
    .where(and(eq(signupFormMarks.id, markId), eq(signupFormMarks.formId, formId)))
    .returning({ id: signupFormMarks.id });
  return removed.length > 0 ? { ok: true } : refuse("not_found");
}

/* ---------- Retention ---------- */

/**
 * When a round stopped taking answers: closed by hand, archived or past its
 * date, whichever came first; null while it still takes them. Reopening clears
 * `closedAt`, so a reopened round counts from its next closing.
 */
const roundClosedAt = (now: Date) => sql`LEAST(
  ${signupFormRounds.closedAt},
  ${signupFormRounds.archivedAt},
  CASE WHEN ${signupFormRounds.closesAt} <= ${now.toISOString()}::timestamptz
    THEN ${signupFormRounds.closesAt} END
)`;

const retentionInterval = sql`make_interval(months => ${SIGNUP_ANSWERS_RETENTION_MONTHS}::int)`;

/** The moment a round's answers are deleted, or null while the round is open. */
const roundEraseAfter = (now: Date) =>
  sql<string | null>`(${roundClosedAt(now)} + ${retentionInterval})`;

/**
 * Nightly: deletes the answers (with their values and ticks) of every round that stopped
 * taking answers 12 months ago. Forms, rounds and questions stay, and each answer's
 * client keeps a short line of it: the form, the round, the day and whether it was paid.
 * One round at a time, its lines and its deletion in one transaction.
 */
export async function deleteExpiredSignupAnswers(now = new Date()): Promise<number> {
  const database = getDatabase();
  const expiredRounds = await database
    .select({
      archivedAt: signupFormRounds.archivedAt,
      formId: signupForms.id,
      id: signupFormRounds.id,
      label: signupFormRounds.label,
      openedAt: signupFormRounds.openedAt,
      productId: signupForms.productId,
      title: sql<string>`coalesce(${signupForms.titleRu}, ${signupForms.titleEn})`,
    })
    .from(signupFormRounds)
    .innerJoin(signupForms, eq(signupForms.id, signupFormRounds.formId))
    .where(sql`${roundEraseAfter(now)} <= ${now.toISOString()}::timestamptz`);

  let deleted = 0;
  for (const round of expiredRounds) {
    deleted += await database.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO ${customerFormTraces}
          (customer_id, form_id, form_title, round_label, submitted_at, paid, removed_at)
        SELECT ${signupAnswers.customerId}, ${round.formId}::uuid, ${round.title},
          ${round.label}, ${signupAnswers.submittedAt}, ${signupAnswerIsPaid(round)},
          ${now.toISOString()}::timestamptz
        FROM ${signupAnswers}
        WHERE ${signupAnswers.roundId} = ${round.id}::uuid
          AND ${signupAnswers.customerId} IS NOT NULL
      `);
      const rows = await tx
        .delete(signupAnswers)
        .where(eq(signupAnswers.roundId, round.id))
        .returning({ id: signupAnswers.id });
      return rows.length;
    });
  }
  return deleted;
}

/* ---------- Answers ---------- */

export type SignupRoundTab = {
  answers: number;
  archivedAt: Date | null;
  id: string;
  label: string;
};

/** The current round first, then the archive, newest first. */
export async function listSignupRounds(formId: string): Promise<SignupRoundTab[]> {
  const rows = await getDatabase()
    .select({
      answers: sql<number>`cast(count(${signupAnswers.id}) as int)`,
      archivedAt: signupFormRounds.archivedAt,
      id: signupFormRounds.id,
      label: signupFormRounds.label,
    })
    .from(signupFormRounds)
    .leftJoin(signupAnswers, eq(signupAnswers.roundId, signupFormRounds.id))
    .where(eq(signupFormRounds.formId, formId))
    .groupBy(signupFormRounds.id)
    .orderBy(
      sql`${signupFormRounds.archivedAt} IS NOT NULL`,
      desc(signupFormRounds.createdAt),
    );
  return rows;
}

export type SignupAnswerRow = {
  country: string | null;
  /** The person's client record: their name opens the card. */
  customerId: string | null;
  /** Successful purchases of the linked buyer: «покупатель · 3 покупки». */
  customerPurchases: number;
  email: string | null;
  fullName: string;
  id: string;
  instagram: string | null;
  locale: "en" | "pl" | "ru" | null;
  markIds: string[];
  note: string;
  offerLabel: string | null;
  paidByHandAt: Date | null;
  /** An invitation to the same email marked «Оплачено вне сайта»: when it was sent. */
  paidOffsiteAt: Date | null;
  paidOnSiteAt: Date | null;
  source: "admin" | "site";
  submittedAt: Date;
  telegram: string | null;
  values: Array<{
    optionCodes: string[] | null;
    questionId: string;
    textValue: string | null;
  }>;
};

/** The round an answer belongs to, for a link straight at the answer. */
export async function findSignupAnswerRound(
  formId: string,
  answerId: string,
): Promise<string | null> {
  const [row] = await getDatabase()
    .select({ roundId: signupAnswers.roundId })
    .from(signupAnswers)
    .where(and(eq(signupAnswers.id, answerId), eq(signupAnswers.formId, formId)))
    .limit(1);
  return row?.roundId ?? null;
}

/** An answer found by the search in the top bar. */
export type AnswerSearchResult = {
  answerId: string;
  atIso: string;
  form: string;
  formId: string;
  isPaid: boolean;
  name: string;
  round: string;
};

/** Answers by the person's name and contacts, the form's title or the round's label. */
export const searchSignupAnswers = async (
  query: string,
  limit: number,
): Promise<AnswerSearchResult[]> => {
  const tokens = toAdminSearchTokens(query);
  if (tokens.length === 0) return [];
  const words = sql`concat_ws(' ', ${signupAnswers.fullName}, ${signupAnswers.email},
    ${signupAnswers.instagramUsername}, ${signupAnswers.telegramUsername},
    ${signupForms.titleRu}, ${signupForms.titleEn}, ${signupFormRounds.label})`;
  const db = getDatabase();
  const rows = await db
    .select({
      answerId: signupAnswers.id,
      form: sql<string>`coalesce(${signupForms.titleRu}, ${signupForms.titleEn})`,
      formId: signupAnswers.formId,
      name: signupAnswers.fullName,
      round: signupFormRounds.label,
      rules: {
        archivedAt: signupFormRounds.archivedAt,
        openedAt: signupFormRounds.openedAt,
        productId: signupForms.productId,
      },
      submittedAt: signupAnswers.submittedAt,
    })
    .from(signupAnswers)
    .innerJoin(signupForms, eq(signupForms.id, signupAnswers.formId))
    .innerJoin(signupFormRounds, eq(signupFormRounds.id, signupAnswers.roundId))
    .where(and(...tokens.map((token) => ilike(words, `%${escapeLikePattern(token)}%`))))
    .orderBy(desc(signupAnswers.submittedAt), desc(signupAnswers.id))
    .limit(limit);

  // «Оплачено» is read live by the round's own rule, as the answers table reads it.
  return Promise.all(
    rows.map(async ({ rules, submittedAt, ...row }) => {
      const [paid] = await db
        .select({ is: signupAnswerIsPaid(rules) })
        .from(signupAnswers)
        .where(eq(signupAnswers.id, row.answerId));
      return { ...row, atIso: submittedAt.toISOString(), isPaid: paid?.is ?? false };
    }),
  );
};

export type SignupAnswersPage = {
  answers: SignupAnswerRow[];
  /** Every question the form ever had: retired ones keep their old answers readable. */
  questions: SignupQuestionRow[];
  marks: SignupMarkRow[];
  round: SignupRoundView & {
    archivedAt: Date | null;
    /** When these answers are deleted; null while the round still takes answers. */
    eraseAfter: Date | null;
  };
  /** The form's tariffs by public id, for the row the admin adds by hand. */
  tariffs: Array<{ id: string; label: string }>;
};

export async function readSignupAnswers(
  formId: string,
  roundId: string,
  now = new Date(),
): Promise<SignupAnswersPage | null> {
  const database = getDatabase();
  const [form] = await database
    .select({ productId: signupForms.productId })
    .from(signupForms)
    .where(eq(signupForms.id, formId))
    .limit(1);
  if (!form) return null;
  const [roundRow] = await database
    .select({ eraseAfter: roundEraseAfter(now), round: signupFormRounds })
    .from(signupFormRounds)
    .where(and(eq(signupFormRounds.id, roundId), eq(signupFormRounds.formId, formId)))
    .limit(1);
  if (!roundRow) return null;
  const { round } = roundRow;

  const payment = {
    archivedAt: round.archivedAt,
    openedAt: round.openedAt,
    productId: form.productId,
  };
  const customerPurchases = sql<number>`(
    SELECT cast(count(*) as int) FROM ${purchases} cp
    WHERE cp.customer_id = ${signupAnswers.customerId} AND cp.outcome = 'succeeded'
      AND cp.settles_invitation_id IS NULL
  )`;

  const [questions, marks, tariffs, rows] = await Promise.all([
    database
      .select()
      .from(signupFormQuestions)
      .where(eq(signupFormQuestions.formId, formId))
      .orderBy(asc(signupFormQuestions.position), asc(signupFormQuestions.createdAt)),
    database
      .select()
      .from(signupFormMarks)
      .where(eq(signupFormMarks.formId, formId))
      .orderBy(asc(signupFormMarks.position)),
    form.productId
      ? database
          .select({ id: productOffers.externalOfferId, label: productOffers.label })
          .from(productOffers)
          .where(
            and(
              eq(productOffers.productId, form.productId),
              eq(productOffers.isActive, true),
            ),
          )
          .orderBy(asc(productOffers.sortOrder))
      : Promise.resolve([]),
    database
      .select({
        country: signupAnswers.country,
        customerId: signupAnswers.customerId,
        customerPurchases,
        email: signupAnswers.email,
        fullName: signupAnswers.fullName,
        id: signupAnswers.id,
        instagram: signupAnswers.instagramUsername,
        locale: signupAnswers.locale,
        note: signupAnswers.note,
        offerLabel: productOffers.label,
        paidByHandAt: signupAnswers.paidMarkedAt,
        paidOffsiteAt: signupAnswerOffsitePaidAt(payment),
        paidOnSiteAt: signupAnswerSitePaidAt(payment),
        source: signupAnswers.source,
        submittedAt: signupAnswers.submittedAt,
        telegram: signupAnswers.telegramUsername,
      })
      .from(signupAnswers)
      .leftJoin(productOffers, eq(productOffers.id, signupAnswers.offerId))
      .where(eq(signupAnswers.roundId, roundId))
      .orderBy(desc(signupAnswers.submittedAt)),
  ]);

  const ids = rows.map((row) => row.id);
  const [values, ticks] = ids.length
    ? await Promise.all([
        database
          .select()
          .from(signupAnswerValues)
          .where(inArray(signupAnswerValues.answerId, ids)),
        database
          .select({
            answerId: signupAnswerMarks.answerId,
            markId: signupAnswerMarks.markId,
          })
          .from(signupAnswerMarks)
          .where(inArray(signupAnswerMarks.answerId, ids)),
      ])
    : [[], []];

  const answers: SignupAnswerRow[] = rows.map((row) => ({
    ...row,
    customerPurchases: row.customerPurchases ?? 0,
    markIds: ticks.filter((tick) => tick.answerId === row.id).map((tick) => tick.markId),
    // A raw timestamp from a subquery arrives as text.
    paidOffsiteAt: row.paidOffsiteAt ? new Date(row.paidOffsiteAt) : null,
    paidOnSiteAt: row.paidOnSiteAt ? new Date(row.paidOnSiteAt) : null,
    values: values
      .filter((value) => value.answerId === row.id)
      .map(({ optionCodes, questionId, textValue }) => ({
        optionCodes,
        questionId,
        textValue,
      })),
  }));
  const paid = answers.filter(
    (answer) => answer.paidByHandAt || answer.paidOffsiteAt || answer.paidOnSiteAt,
  ).length;

  return {
    answers,
    marks,
    questions,
    round: {
      ...toRoundView(round, { answers: answers.length, paid }),
      archivedAt: round.archivedAt,
      // A raw timestamp from an expression arrives as text.
      eraseAfter: roundRow.eraseAfter ? new Date(roundRow.eraseAfter) : null,
    },
    tariffs,
  };
}

/** A row added by hand («+ Строка»): no consent version, no submission key. */
export async function addSignupAnswerByHand(
  formId: string,
  roundId: string,
  input: SignupManualAnswerInput,
  now = new Date(),
): Promise<SignupAdminResult<{ answerId: string }>> {
  return withUniqueRefusals(() =>
    getDatabase().transaction(async (tx) => {
      const [round] = await tx
        .select({
          archivedAt: signupFormRounds.archivedAt,
          id: signupFormRounds.id,
          productId: signupForms.productId,
        })
        .from(signupFormRounds)
        .innerJoin(signupForms, eq(signupForms.id, signupFormRounds.formId))
        .where(and(eq(signupFormRounds.id, roundId), eq(signupFormRounds.formId, formId)))
        .for("update", { of: signupFormRounds });
      if (!round) return refuse("not_found");
      // The archive is a record of a finished round: rows go into the current one.
      if (round.archivedAt) return refuse("round_archived");

      let offerId: string | null = null;
      if (input.offerId) {
        const [offer] = round.productId
          ? await tx
              .select({ id: productOffers.id })
              .from(productOffers)
              .where(
                and(
                  eq(productOffers.productId, round.productId),
                  eq(productOffers.externalOfferId, input.offerId),
                ),
              )
              .limit(1)
          : [];
        if (!offer) return refuse("offer_invalid");
        offerId = offer.id;
      }

      const normalizedEmail = input.email ? input.email.toLowerCase() : null;
      const customerId = await ensureClientForAnswer(
        tx,
        { ...input, normalizedEmail },
        now,
      );
      const [answer] = await tx
        .insert(signupAnswers)
        .values({
          country: input.country,
          customerId,
          email: input.email,
          formId,
          fullName: input.fullName,
          instagramUsername: input.instagram,
          normalizedEmail,
          note: input.note,
          offerId,
          paidMarkedAt: input.paid ? now : null,
          roundId,
          source: "admin",
          submittedAt: now,
          telegramUsername: input.telegram,
        })
        .returning({ id: signupAnswers.id });
      return { answerId: answer!.id, ok: true as const };
    }),
  );
}

export async function changeSignupAnswer(
  formId: string,
  answerId: string,
  change: SignupAnswerPatch,
  now = new Date(),
): Promise<SignupAdminResult> {
  const database = getDatabase();
  const ofForm = and(eq(signupAnswers.id, answerId), eq(signupAnswers.formId, formId));

  if (change.kind === "mark") {
    const [answer, mark] = await Promise.all([
      database
        .select({ id: signupAnswers.id })
        .from(signupAnswers)
        .where(ofForm)
        .limit(1),
      database
        .select({ id: signupFormMarks.id })
        .from(signupFormMarks)
        .where(
          and(eq(signupFormMarks.id, change.markId), eq(signupFormMarks.formId, formId)),
        )
        .limit(1),
    ]);
    if (!answer[0]) return refuse("not_found");
    if (!mark[0]) return refuse("mark_not_found");
    if (change.on) {
      // The row or the mark can go in another tab between the reads and the insert.
      return withUniqueRefusals(async () => {
        await database
          .insert(signupAnswerMarks)
          .values({ answerId, formId, markId: change.markId })
          .onConflictDoNothing();
        return { ok: true as const };
      });
    } else {
      await database
        .delete(signupAnswerMarks)
        .where(
          and(
            eq(signupAnswerMarks.answerId, answerId),
            eq(signupAnswerMarks.markId, change.markId),
          ),
        );
    }
    return { ok: true };
  }

  const updated = await database
    .update(signupAnswers)
    .set(
      change.kind === "paid"
        ? { paidMarkedAt: change.paid ? now : null }
        : { note: change.note },
    )
    // Ticking again keeps the first moment it was ticked.
    .where(
      change.kind === "paid" && change.paid
        ? and(ofForm, isNull(signupAnswers.paidMarkedAt))
        : ofForm,
    )
    .returning({ id: signupAnswers.id });
  if (updated.length > 0) return { ok: true };
  const [exists] = await database
    .select({ id: signupAnswers.id })
    .from(signupAnswers)
    .where(ofForm);
  return exists ? { ok: true } : refuse("not_found");
}

export async function deleteSignupAnswer(
  formId: string,
  answerId: string,
): Promise<SignupAdminResult> {
  const removed = await getDatabase()
    .delete(signupAnswers)
    .where(and(eq(signupAnswers.id, answerId), eq(signupAnswers.formId, formId)))
    .returning({ id: signupAnswers.id });
  return removed.length > 0 ? { ok: true } : refuse("not_found");
}

/** The form's address and titles: the answers screen's heading and the CSV file name. */
export async function readSignupFormHead(formId: string) {
  const [row] = await getDatabase()
    .select({
      slug: signupForms.slug,
      titleEn: signupForms.titleEn,
      titleRu: signupForms.titleRu,
    })
    .from(signupForms)
    .where(eq(signupForms.id, formId))
    .limit(1);
  return row ?? null;
}
