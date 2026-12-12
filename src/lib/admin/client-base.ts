import { getLocalizedOfferMetadataByOfferId } from "@/lib/sellable-products-localization";

/*
 * The client base list (owner decisions 2026-12-12), from plain rows: each
 * client's last own action, a line of what happened with them, and what the
 * «Продукт или поток» filter knows them by. No database here.
 */

/** Clients without a purchase are kept this long after their last own action. */
export const CLIENT_RETENTION_MONTHS = 24;

export type ClientPurchaseFact = {
  at: Date;
  cohortId: string | null;
  cohortTitle: string | null;
  invitation: boolean;
  offerExternalId: string | null;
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
 * The person's own last action: a payment attempt, an invitation, a form, or the
 * day Anna added them. Anna's later edits never count (owner, 2026-12-12).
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

/** A buyer is anyone with a succeeded purchase, an invitation of Anna's included. */
export const isBuyer = (facts: Pick<ClientFacts, "purchases">) =>
  facts.purchases.some((purchase) => purchase.succeeded);

const addMonths = (date: Date, months: number) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
};

/** Until when a client without purchases is kept: 24 months, or Anna's longer keep. */
export const keptUntilOf = (activity: ClientActivity, keptUntil: Date | null) => {
  const byActivity = addMonths(activity.at, CLIENT_RETENTION_MONTHS);
  return keptUntil && keptUntil > byActivity ? keptUntil : byActivity;
};

const purchaseWord = (count: number) => {
  const tens = count % 100;
  const ones = count % 10;
  if (tens >= 11 && tens <= 14) return "покупок";
  if (ones === 1) return "покупка";
  return ones >= 2 && ones <= 4 ? "покупки" : "покупок";
};

const dayMonth = (date: Date) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Warsaw",
    year: "numeric",
  }).format(date);

/** One line for a narrow card: purchases first, then a form, then how they came. */
export const summaryOf = (facts: ClientFacts): string => {
  const paid = facts.purchases.filter((purchase) => purchase.succeeded);
  const last = latest(paid);
  if (last && paid.every((purchase) => purchase.invitation)) {
    return `Приглашение ${dayMonth(last.at)}: ${last.title}`;
  }
  if (last) {
    return `${paid.length} ${purchaseWord(paid.length)}, последняя ${dayMonth(last.at)}: ${last.title}`;
  }
  const form = latest(facts.forms);
  if (form) return `Анкета ${form.formTitle}, набор «${form.round}»`;
  return facts.addedByHand
    ? `Добавлено вручную ${dayMonth(facts.createdAt)}`
    : `В базе с ${dayMonth(facts.createdAt)}`;
};

export type ClientFilterOption = { key: string; label: string };

/**
 * What the «Продукт или поток» filter finds a client by: each Online Group cycle,
 * each other product bought, each form answered.
 */
export const filterOptionsOf = (facts: ClientFacts): ClientFilterOption[] => {
  const options = new Map<string, string>();
  for (const purchase of facts.purchases) {
    if (!purchase.succeeded) continue;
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
