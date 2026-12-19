import { getLocalizedOfferMetadataByOfferId } from "@/lib/sellable-products-localization";

/*
 * The client base list, from plain rows: each
 * client's last own action, a line of what happened with them, and what the
 * «Продукт или поток» filter knows them by. No database here.
 */

/** Clients without a purchase are kept this long after their last own action. */
export const CLIENT_RETENTION_MONTHS = 24;

/** «Скоро удалятся»: the month before a client's day. */
export const SOON_DELETED_DAYS = 30;

/** The nightly cleanup erases at most this many clients, the earliest first. */
export const CLIENT_ERASURES_PER_NIGHT = 10;

export type ClientPurchaseFact = {
  at: Date;
  cohortId: string | null;
  cohortTitle: string | null;
  invitation: boolean;
  offerExternalId: string | null;
  /** A payment through an invitation's pay link: a sale, but not a second purchase. */
  paysInvitation?: boolean;
  succeeded: boolean;
  title: string;
};

export type ClientFormFact = {
  at: Date;
  formId: string | null;
  formTitle: string;
  round: string;
};

export type ClientFacts = {
  addedByHand: boolean;
  createdAt: Date;
  forms: ClientFormFact[];
  purchases: ClientPurchaseFact[];
};

export type ClientActivity = { at: Date; what: string };

const latest = <T extends { at: Date }>(items: T[]) =>
  items.reduce<T | null>(
    (best, item) => (!best || item.at > best.at ? item : best),
    null,
  );

/**
 * The person's own last action: a payment attempt, an invitation, a form, or the day the
 * admin added them. The admin's later edits never count.
 */
export const lastActivityOf = ({
  addedByHand,
  createdAt,
  forms,
  purchases,
}: ClientFacts): ClientActivity => {
  const purchase = latest(purchases);
  const form = latest(forms);
  const candidates: ClientActivity[] = [
    ...(purchase
      ? [
          {
            at: purchase.at,
            what: purchase.invitation
              ? `приглашение: ${purchase.title}`
              : purchase.paysInvitation
                ? `оплата приглашения: ${purchase.title}`
                : purchase.succeeded
                  ? `покупка: ${purchase.title}`
                  : `попытка оплаты: ${purchase.title}`,
          },
        ]
      : []),
    ...(form ? [{ at: form.at, what: `анкета ${form.formTitle}` }] : []),
    ...(addedByHand ? [{ at: createdAt, what: "добавлено вручную" }] : []),
  ];
  return latest(candidates) ?? { at: createdAt, what: "запись в базе" };
};

/** When the person came into the base: their first record, or the record's own day. */
export const firstSeenOf = ({ addedByHand, createdAt, forms, purchases }: ClientFacts) =>
  addedByHand
    ? createdAt
    : [...forms, ...purchases].reduce(
        (first, item) => (item.at < first ? item.at : first),
        createdAt,
      );

/** A buyer is anyone with a succeeded purchase, an admin invitation included. */
export const isBuyer = (facts: Pick<ClientFacts, "purchases">) =>
  facts.purchases.some((purchase) => purchase.succeeded);

const addMonths = (date: Date, months: number) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
};

/** Until when a client without purchases is kept: 24 months, or the admin's longer keep. */
export const keptUntilOf = (activity: ClientActivity, keptUntil: Date | null) => {
  const byActivity = addMonths(activity.at, CLIENT_RETENTION_MONTHS);
  return keptUntil && keptUntil > byActivity ? keptUntil : byActivity;
};

/**
 * What the list shows of a person, as facts the screen words itself: their last purchase
 * (or an admin invitation, when that is all they have), else their last form, else how
 * they came into the base.
 */
export type ClientHighlight =
  | { atIso: string; kind: "purchase" | "invitation"; title: string }
  | { atIso: string; form: string; kind: "form"; round: string }
  | { atIso: string; kind: "added" | "record" };

export const highlightOf = (facts: ClientFacts): ClientHighlight => {
  const paid = facts.purchases.filter((purchase) => purchase.succeeded);
  const last = latest(paid);
  if (last) {
    return {
      atIso: last.at.toISOString(),
      kind: paid.every((purchase) => purchase.invitation) ? "invitation" : "purchase",
      title: last.title,
    };
  }
  const form = latest(facts.forms);
  if (form) {
    return {
      atIso: form.at.toISOString(),
      form: form.formTitle,
      kind: "form",
      round: form.round,
    };
  }
  return {
    atIso: facts.createdAt.toISOString(),
    kind: facts.addedByHand ? "added" : "record",
  };
};

/** Succeeded purchases, admin invitations included; a paid invitation counts once. */
export const purchaseCountOf = (facts: Pick<ClientFacts, "purchases">) =>
  facts.purchases.filter((purchase) => purchase.succeeded && !purchase.paysInvitation)
    .length;

export type ClientFilterOption = { key: string; label: string };

/**
 * What the «Продукт или поток» filter finds a client by: each Online Group cycle,
 * each other product bought, each form answered.
 */
export const filterOptionsOf = (facts: ClientFacts): ClientFilterOption[] => {
  const options = new Map<string, string>();
  for (const purchase of facts.purchases) {
    // A paid invitation is found by its own cycle; its payment carries none.
    if (!purchase.succeeded || purchase.paysInvitation) continue;
    if (purchase.cohortId && purchase.cohortTitle) {
      options.set(`cohort:${purchase.cohortId}`, purchase.cohortTitle);
      continue;
    }
    const product = purchase.offerExternalId
      ? getLocalizedOfferMetadataByOfferId(purchase.offerExternalId, "ru")
      : null;
    if (product) options.set(`product:${product.productId}`, product.productShortTitle);
  }
  for (const form of facts.forms) {
    if (form.formId) options.set(`form:${form.formId}`, `Анкета ${form.formTitle}`);
  }
  return [...options].map(([key, label]) => ({ key, label }));
};
