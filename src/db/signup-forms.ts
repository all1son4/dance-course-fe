import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";

import {
  getSignupRoundState,
  type SignupRoundState,
} from "@/lib/signup-forms/form-state";
import type { NormalizedSignupAnswer } from "@/lib/signup-forms/submission";

import { getDatabase } from "./client";
import {
  customers,
  productOffers,
  products,
  purchases,
  signupAnswers,
  signupAnswerValues,
  signupFormQuestions,
  signupFormRounds,
  signupForms,
} from "./schema";
import type { DatabaseTransaction } from "./transaction";

/*
 * The sign-up forms on the public side: one read for the page and one write for
 * an answer. The write locks the round, so two people racing for the last seat
 * are served one after the other; the unique indexes refuse a repeat by email or
 * Instagram, and the submission key turns a retried request into the same answer.
 */

export type SignupFormPageData = {
  answersCount: number;
  form: typeof signupForms.$inferSelect;
  offers: Array<{ code: string; externalOfferId: string; id: string }>;
  product: { code: string; externalProductId: string } | null;
  questions: Array<typeof signupFormQuestions.$inferSelect>;
  round: typeof signupFormRounds.$inferSelect | null;
  state: SignupRoundState;
};

const countRoundAnswers = async (
  executor: Pick<ReturnType<typeof getDatabase>, "select">,
  roundId: string,
) => {
  const [row] = await executor
    .select({ total: count() })
    .from(signupAnswers)
    .where(eq(signupAnswers.roundId, roundId));
  return row?.total ?? 0;
};

export async function readSignupFormPage(
  slug: string,
  now = new Date(),
): Promise<SignupFormPageData | null> {
  const database = getDatabase();
  const [form] = await database
    .select()
    .from(signupForms)
    .where(eq(signupForms.slug, slug))
    .limit(1);
  if (!form) return null;

  const [[round], questions, product, offers] = await Promise.all([
    database
      .select()
      .from(signupFormRounds)
      .where(
        and(eq(signupFormRounds.formId, form.id), isNull(signupFormRounds.archivedAt)),
      )
      .limit(1),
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
    form.productId
      ? database
          .select({ code: products.code, externalProductId: products.externalProductId })
          .from(products)
          .where(eq(products.id, form.productId))
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
    form.productId
      ? database
          .select({
            code: productOffers.code,
            externalOfferId: productOffers.externalOfferId,
            id: productOffers.id,
          })
          .from(productOffers)
          .where(
            and(
              eq(productOffers.productId, form.productId),
              eq(productOffers.isActive, true),
            ),
          )
          .orderBy(asc(productOffers.sortOrder))
      : Promise.resolve([]),
  ]);

  const answersCount = round ? await countRoundAnswers(database, round.id) : 0;

  return {
    answersCount,
    form,
    offers,
    product,
    questions,
    round: round ?? null,
    state: getSignupRoundState({
      answersCount,
      now,
      publishedAt: form.publishedAt,
      round: round ?? null,
    }),
  };
}

/**
 * The buyer this person already is, if any. Two customers can share an email, so
 * the one with the latest successful purchase wins; Instagram is the fallback.
 */
const findKnownCustomer = async (
  tx: DatabaseTransaction,
  { instagram, normalizedEmail }: { instagram: string; normalizedEmail: string },
) => {
  const lastSuccessfulPurchase = sql`(
    SELECT max(coalesce(${purchases.succeededAt}, ${purchases.firstSeenAt}))
    FROM ${purchases}
    WHERE ${purchases.customerId} = ${customers.id} AND ${purchases.outcome} = 'succeeded'
  )`;
  const pick = (match: ReturnType<typeof eq>) =>
    tx
      .select({ id: customers.id })
      .from(customers)
      .where(match)
      .orderBy(sql`${lastSuccessfulPurchase} DESC NULLS LAST`, desc(customers.updatedAt))
      .limit(1);

  const [byEmail] = await pick(eq(customers.normalizedEmail, normalizedEmail));
  if (byEmail) return byEmail.id;
  const [byInstagram] = await pick(eq(customers.instagramUsername, instagram));
  return byInstagram?.id ?? null;
};

export type SignupSubmitResult =
  | { status: "accepted"; answerId: string; closedNow: boolean }
  | { status: "closed" | "duplicate" | "not_found" };

export async function submitSignupAnswer({
  answer,
  formId,
  locale,
  offerId,
  privacyPolicyVersion,
  roundId,
  submissionKey,
  now = new Date(),
}: {
  answer: NormalizedSignupAnswer;
  formId: string;
  locale: "en" | "pl" | "ru";
  /** The product offer's database id, already checked against the form's tariffs. */
  offerId: string | null;
  privacyPolicyVersion: string;
  roundId: string;
  submissionKey: string;
  now?: Date;
}): Promise<SignupSubmitResult> {
  return getDatabase().transaction(async (tx) => {
    const [round] = await tx
      .select()
      .from(signupFormRounds)
      .where(and(eq(signupFormRounds.id, roundId), eq(signupFormRounds.formId, formId)))
      .for("update");
    if (!round) return { status: "not_found" };

    const findReplay = async () => {
      const [existing] = await tx
        .select({ id: signupAnswers.id })
        .from(signupAnswers)
        .where(eq(signupAnswers.submissionKey, submissionKey))
        .limit(1);
      return existing?.id ?? null;
    };
    const replayedId = await findReplay();
    if (replayedId) return { status: "accepted", answerId: replayedId, closedNow: false };

    const [form] = await tx
      .select({ publishedAt: signupForms.publishedAt })
      .from(signupForms)
      .where(eq(signupForms.id, formId))
      .limit(1);
    const answersCount = await countRoundAnswers(tx, round.id);
    const state = getSignupRoundState({
      answersCount,
      now,
      publishedAt: form?.publishedAt ?? null,
      round: round.archivedAt ? null : round,
    });
    if (state === "draft") return { status: "not_found" };
    if (state !== "open") return { status: "closed" };

    const customerId = await findKnownCustomer(tx, answer);
    const [inserted] = await tx
      .insert(signupAnswers)
      .values({
        country: answer.country,
        customerId,
        email: answer.email,
        formId,
        fullName: answer.fullName,
        instagramUsername: answer.instagram,
        locale,
        normalizedEmail: answer.normalizedEmail,
        offerId,
        privacyPolicyVersion,
        roundId: round.id,
        source: "site",
        submissionKey,
        submittedAt: now,
        telegramUsername: answer.telegram,
      })
      .onConflictDoNothing()
      .returning({ id: signupAnswers.id });

    if (!inserted) {
      const sameSubmission = await findReplay();
      return sameSubmission
        ? { status: "accepted", answerId: sameSubmission, closedNow: false }
        : { status: "duplicate" };
    }

    if (answer.values.length > 0) {
      await tx.insert(signupAnswerValues).values(
        answer.values.map((value) => ({
          answerId: inserted.id,
          formId,
          optionCodes: value.optionCodes,
          questionId: value.questionId,
          textValue: value.textValue,
        })),
      );
    }

    // The last seat closes the round in the same transaction that took it.
    const closedNow = round.seatLimit !== null && answersCount + 1 >= round.seatLimit;
    if (closedNow) {
      await tx
        .update(signupFormRounds)
        .set({ closedAt: now, isOpen: false })
        .where(eq(signupFormRounds.id, round.id));
    }

    return { status: "accepted", answerId: inserted.id, closedNow };
  });
}
