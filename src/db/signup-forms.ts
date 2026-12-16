import { and, asc, count, eq, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";

import {
  getSignupRoundState,
  type SignupRoundState,
} from "@/lib/signup-forms/form-state";
import type { NormalizedSignupAnswer } from "@/lib/signup-forms/submission";

import { getDatabase } from "./client";
import { ensureClientForAnswer } from "./client-from-answer";
import {
  productOffers,
  products,
  purchases,
  signupAnswers,
  signupAnswerValues,
  type SignupFormPlace,
  signupFormQuestions,
  signupFormRounds,
  signupForms,
} from "./schema";

/*
 * The sign-up forms on the public side: one read for the page and one write for
 * an answer. A seat is taken by a paid answer, not by a sign-up: once as many
 * answers are paid as there are seats, the round takes no more. The write locks
 * the round, the unique indexes refuse a repeat by email or Instagram, and the
 * submission key turns a retried request into the same answer.
 */

export type SignupFormPageData = {
  form: typeof signupForms.$inferSelect;
  offers: Array<{ code: string; externalOfferId: string; id: string }>;
  product: { code: string; externalProductId: string } | null;
  questions: Array<typeof signupFormQuestions.$inferSelect>;
  round: typeof signupFormRounds.$inferSelect | null;
  /** Answers paid for: the seats taken. */
  seatsTaken: number;
  state: SignupRoundState;
};

type SignupRoundPayment = {
  archivedAt: Date | null;
  openedAt: Date | null;
  productId: string | null;
};

/**
 * The site purchases that pay for an answer's seat: the form's product, bought on the
 * site by the same email or Instagram while the round was the current one (from its
 * opening until it went to the archive, so a later cohort's purchase never shows as paid
 * in an older round). Null when the form has no product (offline places are paid only by
 * the admin's tick). The purchase's handle is compared the way the form stores one:
 * lower case, no «@».
 *
 * One purchase pays one seat. The email decides first: a gift bought with the
 * buyer's own email and a friend's Instagram pays the buyer's answer when the
 * buyer signed up too, not both. The handle counts only when the purchase's
 * email belongs to no other answer in the round.
 */
const sitePurchasesOfAnswer = ({
  archivedAt,
  openedAt,
  productId,
}: SignupRoundPayment) =>
  productId && openedAt
    ? sql`FROM ${purchases} p
        WHERE p.product_id = ${productId}
          AND p.source = 'stripe'
          AND p.outcome = 'succeeded'
          AND coalesce(p.succeeded_at, p.first_seen_at) >= ${openedAt.toISOString()}::timestamptz
          ${archivedAt ? sql`AND coalesce(p.succeeded_at, p.first_seen_at) < ${archivedAt.toISOString()}::timestamptz` : sql``}
          AND (
            lower(btrim(p.customer_email_snapshot)) = ${signupAnswers.normalizedEmail}
            OR (
              ltrim(lower(btrim(p.customer_instagram_username_snapshot)), '@') = ${signupAnswers.instagramUsername}
              AND NOT EXISTS (
                SELECT 1 FROM ${signupAnswers} other
                WHERE other.round_id = ${signupAnswers.roundId}
                  AND other.id <> ${signupAnswers.id}
                  AND other.normalized_email = lower(btrim(p.customer_email_snapshot))
              )
            )
          )`
    : null;

/**
 * An invitation to the form's product marked «Оплачено вне сайта», sent to the same
 * email while the round was the current one. Read live, like a site purchase: marked
 * otherwise again, it pays for nothing, and the admin's own tick stays.
 */
const offsiteInvitationsOfAnswer = ({
  archivedAt,
  openedAt,
  productId,
}: SignupRoundPayment) =>
  productId && openedAt
    ? sql`FROM ${purchases} p
        WHERE p.product_id = ${productId}
          AND p.source = 'admin_offer_link'
          AND p.invitation_payment = 'paid_offsite'
          AND p.outcome = 'succeeded'
          AND p.first_seen_at >= ${openedAt.toISOString()}::timestamptz
          ${archivedAt ? sql`AND p.first_seen_at < ${archivedAt.toISOString()}::timestamptz` : sql``}
          AND lower(btrim(p.customer_email_snapshot)) = ${signupAnswers.normalizedEmail}`
    : null;

/**
 * An invitation to the form's product sent to the same email while the round was the
 * current one and paid later through its pay link (`paid` is that payment): paid on
 * the site, whenever the payment came.
 */
const paidLinkInvitationsOfAnswer = ({
  archivedAt,
  openedAt,
  productId,
}: SignupRoundPayment) =>
  productId && openedAt
    ? sql`FROM ${purchases} p
        JOIN ${purchases} paid
          ON paid.settles_invitation_id = p.id AND paid.outcome = 'succeeded'
        WHERE p.product_id = ${productId}
          AND p.source = 'admin_offer_link'
          AND p.invitation_payment = 'paid_site'
          AND p.outcome = 'succeeded'
          AND p.first_seen_at >= ${openedAt.toISOString()}::timestamptz
          ${archivedAt ? sql`AND p.first_seen_at < ${archivedAt.toISOString()}::timestamptz` : sql``}
          AND lower(btrim(p.customer_email_snapshot)) = ${signupAnswers.normalizedEmail}`
    : null;

/**
 * «Оплачено» for an answer: the admin ticked it, the same email or Instagram bought the
 * form's product on the site after the round opened, or the same email was invited to it
 * and paid past the site or through its pay link. A form bound to a place (offline) is
 * paid only by the admin's tick.
 */
export const signupAnswerIsPaid = (round: SignupRoundPayment) => {
  const exists = (from: SQL | null) =>
    from ? sql`EXISTS (SELECT 1 ${from})` : sql`false`;
  return sql<boolean>`(${signupAnswers.paidMarkedAt} IS NOT NULL
    OR ${exists(sitePurchasesOfAnswer(round))}
    OR ${exists(offsiteInvitationsOfAnswer(round))}
    OR ${exists(paidLinkInvitationsOfAnswer(round))})`;
};

/** When the site purchase (or the pay link) that paid for the answer went through, or null. */
export const signupAnswerSitePaidAt = (round: SignupRoundPayment) => {
  const sitePurchases = sitePurchasesOfAnswer(round);
  const paidLinks = paidLinkInvitationsOfAnswer(round);
  return sitePurchases && paidLinks
    ? sql<string | null>`least(
        (SELECT min(coalesce(p.succeeded_at, p.first_seen_at)) ${sitePurchases}),
        (SELECT min(coalesce(paid.succeeded_at, paid.first_seen_at)) ${paidLinks})
      )`
    : sql<string | null>`NULL::timestamptz`;
};

/** When the invitation paid past the site was sent, or null. */
export const signupAnswerOffsitePaidAt = (round: SignupRoundPayment) => {
  const invitations = offsiteInvitationsOfAnswer(round);
  return invitations
    ? sql<string | null>`(SELECT min(p.first_seen_at) ${invitations})`
    : sql<string | null>`NULL::timestamptz`;
};

const countPaidAnswers = async (
  executor: Pick<ReturnType<typeof getDatabase>, "select">,
  round: { archivedAt: Date | null; id: string; openedAt: Date | null },
  productId: string | null,
) => {
  const [row] = await executor
    .select({ total: count() })
    .from(signupAnswers)
    .where(
      and(
        eq(signupAnswers.roundId, round.id),
        signupAnswerIsPaid({
          archivedAt: round.archivedAt,
          openedAt: round.openedAt,
          productId,
        }),
      ),
    );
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

  const seatsTaken = round ? await countPaidAnswers(database, round, form.productId) : 0;

  return {
    form,
    offers,
    product,
    questions,
    round: round ?? null,
    seatsTaken,
    state: getSignupRoundState({
      now,
      publishedAt: form.publishedAt,
      round: round ?? null,
      seatsTaken,
    }),
  };
}

/** A form the site's buttons can point at: bound to a product or a place, published. */
export type PublishedSignupForm = {
  place: SignupFormPlace | null;
  /** The product's public id, the one the catalogue and the cards use. */
  productExternalId: string | null;
  slug: string;
  state: SignupRoundState;
};

/**
 * The same forms before the clock is applied: plain values only (dates as ISO
 * strings), so the site can cache them and still judge a passed date at the
 * moment a card is drawn.
 */
export type PublishedSignupFormRound = Omit<PublishedSignupForm, "state"> & {
  publishedAt: string | null;
  round: {
    closesAt: string | null;
    isOpen: boolean;
    openedAt: string | null;
    seatLimit: number | null;
  } | null;
  seatsTaken: number;
};

/**
 * Every published form that a card on the site may lead to, with its current
 * round. Seats are counted only where they can close the round (an open round
 * with a limit); everything else is decided by the round alone.
 */
export async function readPublishedSignupFormRounds(): Promise<
  PublishedSignupFormRound[]
> {
  const database = getDatabase();
  const rows = await database
    .select({
      form: signupForms,
      productExternalId: products.externalProductId,
      round: signupFormRounds,
    })
    .from(signupForms)
    .leftJoin(
      signupFormRounds,
      and(
        eq(signupFormRounds.formId, signupForms.id),
        isNull(signupFormRounds.archivedAt),
      ),
    )
    .leftJoin(products, eq(products.id, signupForms.productId))
    .where(
      and(
        isNotNull(signupForms.publishedAt),
        or(isNotNull(signupForms.productId), isNotNull(signupForms.place)),
      ),
    );

  return Promise.all(
    rows.map(async ({ form, productExternalId, round }) => ({
      place: form.place,
      productExternalId,
      publishedAt: form.publishedAt?.toISOString() ?? null,
      round: round
        ? {
            closesAt: round.closesAt?.toISOString() ?? null,
            isOpen: round.isOpen,
            openedAt: round.openedAt?.toISOString() ?? null,
            seatLimit: round.seatLimit,
          }
        : null,
      seatsTaken:
        round?.isOpen && round.seatLimit !== null
          ? await countPaidAnswers(database, round, form.productId)
          : 0,
      slug: form.slug,
    })),
  );
}

const toDate = (value: string | null) => (value ? new Date(value) : null);

/** Each form's state at `now`. */
export const withSignupStates = (
  forms: PublishedSignupFormRound[],
  now: Date,
): PublishedSignupForm[] =>
  forms.map(({ place, productExternalId, publishedAt, round, seatsTaken, slug }) => ({
    place,
    productExternalId,
    slug,
    state: getSignupRoundState({
      now,
      publishedAt: toDate(publishedAt),
      round: round
        ? {
            closesAt: toDate(round.closesAt),
            isOpen: round.isOpen,
            openedAt: toDate(round.openedAt),
            seatLimit: round.seatLimit,
          }
        : null,
      seatsTaken,
    }),
  }));

export async function readPublishedSignupForms(
  now = new Date(),
): Promise<PublishedSignupForm[]> {
  return withSignupStates(await readPublishedSignupFormRounds(), now);
}

export type SignupSubmitResult =
  | { status: "accepted"; answerId: string }
  | { status: "closed" | "duplicate" | "full" | "not_found" };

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
        .where(
          and(
            eq(signupAnswers.submissionKey, submissionKey),
            eq(signupAnswers.formId, formId),
          ),
        )
        .limit(1);
      return existing?.id ?? null;
    };
    const replayedId = await findReplay();
    if (replayedId) return { status: "accepted", answerId: replayedId };

    const [form] = await tx
      .select({ productId: signupForms.productId, publishedAt: signupForms.publishedAt })
      .from(signupForms)
      .where(eq(signupForms.id, formId))
      .limit(1);
    const state = getSignupRoundState({
      now,
      publishedAt: form?.publishedAt ?? null,
      round: round.archivedAt ? null : round,
      seatsTaken: await countPaidAnswers(tx, round, form?.productId ?? null),
    });
    if (state === "draft") return { status: "not_found" };
    if (state === "full") return { status: "full" };
    if (state !== "open") return { status: "closed" };

    const [inserted] = await tx
      .insert(signupAnswers)
      .values({
        country: answer.country,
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
        ? { status: "accepted", answerId: sameSubmission }
        : { status: "duplicate" };
    }

    // Only an accepted answer puts its author in the client base.
    const customerId = await ensureClientForAnswer(tx, answer, now);
    if (customerId) {
      await tx
        .update(signupAnswers)
        .set({ customerId })
        .where(eq(signupAnswers.id, inserted.id));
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

    return { status: "accepted", answerId: inserted.id };
  });
}
