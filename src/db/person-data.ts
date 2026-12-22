import { desc, eq, inArray, or, type SQL, sql } from "drizzle-orm";

import {
  type ClientFacts,
  isBuyer,
  keptUntilOf,
  lastActivityOf,
} from "@/lib/admin/client-base";
import {
  historyEventsOf,
  type HistoryFacts,
  type HistoryItem,
  historyLetterTitle,
  sortHistory,
} from "@/lib/admin/client-history";
import { choiceKey, isNetworkHandle } from "@/lib/admin/client-input";
import {
  ACCESS_END_MARGIN_MS,
  type PersonAccess,
  toPersonAccesses,
} from "@/lib/admin/person-access";
import { ERASED_PERSON_NAME, type PersonKey } from "@/lib/admin/person-key";
import { escapeLikePattern, toAdminSearchTokens } from "@/lib/admin/search-tokens";
import { formatMinorAmount } from "@/lib/minor-amount";
import { buildMyAccessCards } from "@/lib/my-access/cards";
import { getAdminPurchaseLine } from "@/lib/sellable-products-localization";
import { DAY_MS } from "@/lib/time";

import { getDatabase } from "./client";
import { readClientGroups } from "./client-groups";
import { readHistoryEntries } from "./client-history";
import {
  accessEntitlements,
  customerDismissedValues,
  customerFormTraces,
  customerMarkLinks,
  customers,
  emailCampaignLeads,
  invoices,
  onlineGroupCohorts,
  purchases,
  signupAnswers,
  signupFormRounds,
  signupForms,
  telegramAccessTokens,
  telegramUserBindings,
} from "./schema";
import { signupAnswerIsPaid } from "./signup-forms";
import type { DatabaseTransaction } from "./transaction";

/*
 * «Клиенты»: finds a person and everything the site keeps about them. A person is a
 * client record with the records tied to it (by the record, or by its email for
 * older rows); an email nobody's record holds is a person of its own. The same
 * Telegram account on another email is shown, never merged: it may be a friend the
 * access was bought for.
 */

type Executor = ReturnType<typeof getDatabase> | DatabaseTransaction;

const SEARCH_LIMIT = 20;
/** Stripe repeats an undelivered event for three days; a week covers every late one. */
const RECENT_PAYMENT_MS = 7 * DAY_MS;

export type PersonSearchResult = {
  key: string;
  email: string;
  name: string;
  hasPurchase: boolean;
  hasAnswer: boolean;
  /** Handles without "@", "" when unknown. */
  instagram: string;
  telegram: string;
  /** The latest purchase, answer or sign-up for letters; null for none. */
  lastAtIso: string | null;
};

/**
 * People by name, email, Instagram or Telegram; every word of the query must match.
 * Joined records are one person, found by the values of any of them.
 */
export const searchPeople = async (
  query: string,
  limit = SEARCH_LIMIT,
): Promise<PersonSearchResult[]> => {
  const tokens = toAdminSearchTokens(query);
  if (tokens.length === 0) return [];

  const matches = sql.join(
    tokens.map(
      (token) =>
        sql`lower(string_agg(m.words, ' ')) LIKE ${`%${escapeLikePattern(token)}%`}`,
    ),
    sql` AND `,
  );
  // The person's own record speaks first, then whatever was said last.
  const latest = (column: SQL) => sql`(array_agg(${column}
    ORDER BY (m.source = 'customer' AND k.merged_into_id IS NULL) DESC, m.seen DESC)
    FILTER (WHERE btrim(coalesce(${column}, '')) <> ''))[1]`;
  const rows = await getDatabase().execute<{
    email: string | null;
    has_answer: boolean;
    has_purchase: boolean;
    instagram: string | null;
    key: string;
    last_at: string | null;
    name: string | null;
    telegram: string | null;
  }>(sql`
    WITH mentions AS (
      SELECT 'customer:' || c.id AS key,
        lower(btrim(c.normalized_email)) AS email, c.full_name AS name,
        c.instagram_username AS instagram, c.telegram_username AS telegram,
        concat_ws(' ', c.normalized_email, c.full_name, c.instagram_username, c.telegram_username, c.telegram_user_id) AS words,
        'customer' AS source, c.updated_at AS seen
      FROM customers c
      UNION ALL
      SELECT coalesce('customer:' || p.customer_id, 'email:' || p.email, 'purchase:' || p.id), p.email, p.name,
        p.instagram, p.telegram,
        concat_ws(' ', p.email, p.name, p.instagram, p.telegram, p.telegram_user_id, b.words),
        'purchase', p.seen
      FROM (
        SELECT p.id, p.telegram_user_id, coalesce(p.succeeded_at, p.first_seen_at) AS seen,
          coalesce(p.customer_id, (SELECT k.id FROM customers k
            WHERE k.normalized_email = lower(btrim(p.customer_email_snapshot)))) AS customer_id,
          lower(coalesce(nullif(btrim(p.customer_email_snapshot), ''), nullif(btrim(c.normalized_email), ''))) AS email,
          nullif(btrim(p.customer_full_name_snapshot), '') AS name,
          p.customer_instagram_username_snapshot AS instagram,
          p.customer_telegram_username_snapshot AS telegram
        FROM purchases p
        LEFT JOIN customers c ON c.id = p.customer_id
        WHERE p.customer_full_name_snapshot IS DISTINCT FROM ${ERASED_PERSON_NAME}
      ) p
      LEFT JOIN LATERAL (
        SELECT string_agg(concat_ws(' ', b.telegram_username, b.telegram_user_id), ' ') AS words
        FROM telegram_user_bindings b WHERE b.purchase_id = p.id
      ) b ON true
      UNION ALL
      SELECT coalesce('customer:' || a.customer_id, 'email:' || a.email, 'answer:' || a.id), a.email, a.name,
        a.instagram, a.telegram,
        concat_ws(' ', a.email, a.name, a.instagram, a.telegram), 'answer', a.seen
      FROM (
        SELECT a.id, a.submitted_at AS seen, coalesce(a.customer_id, (SELECT k.id FROM customers k
            WHERE k.normalized_email = lower(btrim(a.normalized_email)))) AS customer_id,
          lower(coalesce(nullif(btrim(a.normalized_email), ''), nullif(btrim(c.normalized_email), ''))) AS email,
          a.full_name AS name, a.instagram_username AS instagram, a.telegram_username AS telegram
        FROM signup_answers a
        LEFT JOIN customers c ON c.id = a.customer_id
      ) a
      UNION ALL
      -- A bare unsubscribe is what an erasure leaves behind: not a person to find.
      SELECT coalesce('customer:' || k.id, 'email:' || l.normalized_email), l.normalized_email,
        nullif(btrim(l.full_name), ''), NULL, NULL,
        concat_ws(' ', l.normalized_email, l.full_name, l.social_contact), 'lead', l.created_at
      FROM email_campaign_leads l
      LEFT JOIN customers k ON k.normalized_email = l.normalized_email
      WHERE l.email_send_status <> 'blocked'
        OR btrim(l.full_name) <> '' OR btrim(l.social_contact) <> ''
    )
    SELECT coalesce('customer:' || k.merged_into_id, m.key) AS key,
      ${latest(sql`m.email`)} AS email,
      ${latest(sql`m.name`)} AS name,
      ${latest(sql`m.instagram`)} AS instagram,
      ${latest(sql`m.telegram`)} AS telegram,
      max(m.seen) FILTER (WHERE m.source <> 'customer') AS last_at,
      bool_or(m.source = 'purchase') AS has_purchase,
      bool_or(m.source = 'answer') AS has_answer
    FROM mentions m
    LEFT JOIN customers k ON 'customer:' || k.id = m.key
    GROUP BY 1
    HAVING ${matches}
    ORDER BY max(m.seen) DESC
    LIMIT ${limit}
  `);

  return rows.map((row) => ({
    email: row.email ?? "",
    hasAnswer: row.has_answer,
    hasPurchase: row.has_purchase,
    instagram: (row.instagram ?? "").replace(/^@+/u, ""),
    key: row.key,
    lastAtIso: row.last_at ? new Date(row.last_at).toISOString() : null,
    name: row.name ?? "",
    telegram: (row.telegram ?? "").replace(/^@+/u, ""),
  }));
};

export type PersonRecords = {
  answerIds: string[];
  customerIds: string[];
  emails: string[];
  leadIds: string[];
  purchaseIds: string[];
  /** Telegram accounts of this person's purchases. */
  telegramUserIds: string[];
};

const unique = (values: Array<string | null | undefined>) => [
  ...new Set(values.filter((value): value is string => Boolean(value))),
];
const emailOf = (column: SQL | typeof purchases.customerEmailSnapshot) =>
  sql<string | null>`lower(btrim(${column}))`;
/** `or()` of the conditions that have something to match; nothing matches nothing. */
const anyOf = (...conditions: Array<SQL | undefined>) => or(...conditions) ?? sql`false`;
const within = (
  column: SQL | Parameters<typeof inArray>[0],
  values: string[],
): SQL | undefined => (values.length ? inArray(column as SQL, values) : undefined);

/** Every record of one person. */
export const collectPersonRecords = async (
  db: Executor,
  key: PersonKey,
): Promise<PersonRecords> => {
  const keyEmails = key.kind === "email" ? [key.email] : [];
  const keyCustomers = key.kind === "customer" ? [key.id] : [];
  const keyPurchases = key.kind === "purchase" ? [key.id] : [];
  const keyAnswers = key.kind === "answer" ? [key.id] : [];
  const purchaseEmail = emailOf(purchases.customerEmailSnapshot);

  const named = await db
    .select({ customerId: purchases.customerId })
    .from(purchases)
    .where(anyOf(within(purchaseEmail, keyEmails), within(purchases.id, keyPurchases)));
  const found = await db
    .select({ id: customers.id })
    .from(customers)
    .where(
      anyOf(
        within(emailOf(sql`${customers.normalizedEmail}`), keyEmails),
        within(customers.id, unique(named.map((row) => row.customerId))),
        within(customers.id, keyCustomers),
      ),
    );
  // Records the admin joined are one person: every record of the group comes along.
  const groups = await readClientGroups(db);
  const people = await db
    .select({
      email: emailOf(sql`${customers.normalizedEmail}`),
      id: customers.id,
      telegramUserId: customers.telegramUserId,
    })
    .from(customers)
    .where(
      anyOf(
        within(customers.id, unique(found.flatMap((row) => groups.membersOf(row.id)))),
      ),
    );
  const customerIds = people.map((row) => row.id);
  const customerEmails = unique([...keyEmails, ...people.map((row) => row.email)]);
  const bought = await db
    .select({
      email: purchaseEmail,
      id: purchases.id,
      telegramUserId: purchases.telegramUserId,
    })
    .from(purchases)
    .where(
      anyOf(
        within(purchaseEmail, customerEmails),
        within(purchases.customerId, customerIds),
        within(purchases.id, keyPurchases),
      ),
    );
  const emails = unique([...customerEmails, ...bought.map((row) => row.email)]);
  const purchaseIds = bought.map((row) => row.id);
  const answers = await db
    .select({ id: signupAnswers.id })
    .from(signupAnswers)
    .where(
      anyOf(
        within(signupAnswers.normalizedEmail, emails),
        within(signupAnswers.customerId, customerIds),
        within(signupAnswers.id, keyAnswers),
      ),
    );
  const leads = await db
    .select({ id: emailCampaignLeads.id })
    .from(emailCampaignLeads)
    .where(anyOf(within(emailCampaignLeads.normalizedEmail, emails)));
  const accounts = [
    await db
      .select({ id: telegramUserBindings.telegramUserId })
      .from(telegramUserBindings)
      .where(anyOf(within(telegramUserBindings.purchaseId, purchaseIds))),
    await db
      .select({ id: telegramAccessTokens.telegramUserId })
      .from(telegramAccessTokens)
      .where(anyOf(within(telegramAccessTokens.purchaseId, purchaseIds))),
    await db
      .select({ id: accessEntitlements.telegramUserId })
      .from(accessEntitlements)
      .where(anyOf(within(accessEntitlements.purchaseId, purchaseIds))),
  ].flat();

  return {
    answerIds: answers.map((row) => row.id),
    customerIds,
    emails,
    leadIds: leads.map((row) => row.id),
    purchaseIds,
    telegramUserIds: unique([
      ...people.map((row) => row.telegramUserId),
      ...bought.map((row) => row.telegramUserId),
      ...accounts.map((row) => row.id),
    ]),
  };
};

export const isKnownPerson = (records: PersonRecords) =>
  records.customerIds.length +
    records.purchaseIds.length +
    records.answerIds.length +
    records.leadIds.length >
  0;

/** The purchases of somebody else with the same Telegram accounts. */
export const listSameTelegramPurchases = async (
  db: Executor,
  { purchaseIds, telegramUserIds }: PersonRecords,
) => {
  if (telegramUserIds.length === 0) return [];
  const bound = await db
    .select({
      id: telegramUserBindings.purchaseId,
      telegramUserId: telegramUserBindings.telegramUserId,
    })
    .from(telegramUserBindings)
    .where(inArray(telegramUserBindings.telegramUserId, telegramUserIds));
  const rows = await db
    .select({
      customerEmail: customers.normalizedEmail,
      email: purchases.customerEmailSnapshot,
      id: purchases.id,
      name: purchases.customerFullNameSnapshot,
      telegramUserId: purchases.telegramUserId,
    })
    .from(purchases)
    .leftJoin(customers, eq(customers.id, purchases.customerId))
    .where(
      anyOf(
        within(purchases.telegramUserId, telegramUserIds),
        within(
          purchases.id,
          bound.map((row) => row.id),
        ),
      ),
    );

  return rows
    .filter((row) => !purchaseIds.includes(row.id))
    .map((row) => {
      const email = (row.email?.trim() || row.customerEmail?.trim() || "").toLowerCase();
      return {
        key: email ? `email:${email}` : `purchase:${row.id}`,
        label: email || row.name?.trim() || "Доступ без почты",
        telegramUserIds: unique([
          row.telegramUserId,
          ...bound
            .filter((item) => item.id === row.id)
            .map((item) => item.telegramUserId),
        ]),
      };
    });
};

export type ErasureObstacles = {
  accesses: PersonAccess[];
  /** The newest payment attempt is under a week old: until when to wait. */
  recentPaymentUntil: string | null;
};

/** What has to end first, and what the person loses for good. */
export const findErasureObstacles = async (
  db: Executor,
  { purchaseIds }: PersonRecords,
  now: Date,
): Promise<ErasureObstacles> => {
  if (purchaseIds.length === 0) return { accesses: [], recentPaymentUntil: null };

  const rows = await db
    .select({
      cohortId: purchases.onlineGroupCohortId,
      firstSeenAt: purchases.firstSeenAt,
      id: purchases.id,
      invitationKind: purchases.invitationKind,
      offerExternalId: purchases.offerExternalId,
      outcome: purchases.outcome,
      productExternalId: purchases.productExternalId,
      succeededAt: purchases.succeededAt,
      telegramUserId: purchases.telegramUserId,
    })
    .from(purchases)
    .where(inArray(purchases.id, purchaseIds));
  const rights = await db
    .select({
      accessKey: accessEntitlements.accessKey,
      accessWorkflow: accessEntitlements.accessWorkflow,
      expiresAt: accessEntitlements.expiresAt,
      purchaseId: accessEntitlements.purchaseId,
      revokedAt: accessEntitlements.revokedAt,
      sourceKind: accessEntitlements.sourceKind,
      startsAt: accessEntitlements.startsAt,
      status: accessEntitlements.status,
    })
    .from(accessEntitlements)
    .where(inArray(accessEntitlements.purchaseId, purchaseIds));
  const cohortIds = unique(rows.map((row) => row.cohortId));
  const cohorts = cohortIds.length
    ? await db
        .select({
          accessEndsAt: onlineGroupCohorts.accessEndsAt,
          closedAt: onlineGroupCohorts.closedAt,
          durationWeeks: onlineGroupCohorts.durationWeeks,
          id: onlineGroupCohorts.id,
          startsAt: onlineGroupCohorts.startsAt,
          title: onlineGroupCohorts.title,
        })
        .from(onlineGroupCohorts)
        .where(inArray(onlineGroupCohorts.id, cohortIds))
    : [];
  const boughtAt = (row: (typeof rows)[number]) => row.succeededAt ?? row.firstSeenAt;
  const newest = Math.max(...rows.map((row) => boughtAt(row).getTime()));

  return {
    accesses: toPersonAccesses(
      buildMyAccessCards(
        {
          cohorts,
          purchases: rows
            .filter((row) => row.outcome === "succeeded")
            .map((row) => ({
              boughtAt: boughtAt(row),
              cohortId: row.cohortId,
              id: row.id,
              invitationKind: row.invitationKind,
              offerExternalId: row.offerExternalId ?? "",
              productExternalId: row.productExternalId ?? "",
              telegramUserId: row.telegramUserId,
            })),
          rights,
        },
        new Date(now.getTime() - ACCESS_END_MARGIN_MS),
      ),
    ),
    recentPaymentUntil:
      newest + RECENT_PAYMENT_MS > now.getTime()
        ? new Date(newest + RECENT_PAYMENT_MS).toISOString()
        : null,
  };
};

export type ClientChoiceField = "country" | "fullName" | "instagram" | "telegram";

/** A value a form, a payment, a chat join or a joined record holds for a field. */
export type PersonAlternative = {
  atIso: string;
  /** Where it came from: «анкета Impro Room», «оплата», «вход в чат». */
  source: string;
  value: string;
};

/**
 * One field of the card with the other values seen for it: the card's own value stays
 * the main one, the admin puts another in its place or turns it down. Only fields with
 * something to offer are listed.
 */
export type PersonFieldChoice = {
  current: string | null;
  field: ClientChoiceField;
  options: PersonAlternative[];
};

export type PersonFormLine = {
  atIso: string;
  form: string;
  paid: boolean;
  /** Its answers are gone (12 months after the round): only this line stays. */
  removedIso: string | null;
  round: string;
};

export type PersonCard = ErasureObstacles & {
  answers: { atIso: string; id: string; title: string }[];
  /** The client record behind the card, null for a waitlist address or a lone record. */
  client: {
    addedByHand: boolean;
    /** The record's own values, as the admin edits them. */
    contacts: {
      country: string | null;
      email: string | null;
      fullName: string | null;
      instagram: string | null;
      telegram: string | null;
    };
    country: string | null;
    choices: PersonFieldChoice[];
    /**
     * A client without purchases: kept until this day, and the reason if they were kept
     * longer.
     */
    keptReason: string | null;
    keptUntilIso: string | null;
    id: string;
    lastActivity: { atIso: string; what: string };
    /** Records joined to this person (the main record is the card itself). */
    linked: { email: string | null; key: string; name: string; purchases: number }[];
    markIds: string[];
    note: string | null;
    since: { atIso: string; how: string };
    /** Known only by a Telegram account: no email for «Мой доступ». */
    telegramOnly: boolean;
  } | null;
  forms: PersonFormLine[];
  /** What the admin did and what the person did on the site, newest first. */
  history: HistoryItem[];
  emails: string[];
  instagram: string[];
  key: string;
  mailings: number;
  names: string[];
  purchases: {
    amountLabel: string;
    atIso: string;
    id: string;
    invoiceNumber: string;
    /** What an old invitation or an early payment kept in the Telegram field instead of a handle. */
    label: string | null;
    paid: boolean;
    /** Opens the purchase in «Покупки». */
    paymentIntentId: string;
    title: string;
  }[];
  sameTelegram: { key: string; label: string }[];
  telegram: string[];
  unsubscribed: boolean;
};

const handle = (value: string | null) => value?.trim().replace(/^@+/u, "") ?? "";

/**
 * Before invitations, a manual access kept the admin's «Для кого» label in the Telegram
 * field.
 */
const isOldInvitation = (purchase: typeof purchases.$inferSelect) =>
  purchase.source === "admin_offer_link" && purchase.invitationKind === null;

/** A purchase's Telegram when it is a handle; a label, a name or an address is not. */
const purchaseTelegram = (purchase: typeof purchases.$inferSelect) =>
  !isOldInvitation(purchase) &&
  isNetworkHandle("telegram", purchase.customerTelegramUsernameSnapshot)
    ? purchase.customerTelegramUsernameSnapshot
    : null;

const purchaseLabel = (purchase: typeof purchases.$inferSelect) => {
  const value = purchase.customerTelegramUsernameSnapshot?.trim();
  if (!value) return null;
  if (isOldInvitation(purchase)) return `Для кого: ${value}`;
  return isNetworkHandle("telegram", value) ? null : `В поле Telegram: ${value}`;
};

/**
 * The client's own facts on the card: since when and how they came, their last own
 * action, how long they are kept without a purchase, and the other values forms,
 * payments, chat joins and joined records hold (a form or a payment only fills empty
 * fields; the admin picks the main value or turns one down). A value that is not a
 * handle is never offered as one.
 */
const describeClient = ({
  answers,
  customer,
  dismissed,
  facts,
  joins,
  linked,
  markIds,
  others,
  purchases: bought,
}: {
  answers: { answer: typeof signupAnswers.$inferSelect; title: string }[];
  customer: typeof customers.$inferSelect;
  /** `field:value` pairs the admin turned down. */
  dismissed: Set<string>;
  facts: ClientFacts;
  /** Handles Telegram reported when the person joined a chat. */
  joins: { boundAt: Date; telegramUsername: string | null }[];
  linked: NonNullable<PersonCard["client"]>["linked"];
  markIds: string[];
  /** The person's other records, joined to this one. */
  others: (typeof customers.$inferSelect)[];
  purchases: (typeof purchases.$inferSelect)[];
}): NonNullable<PersonCard["client"]> => {
  const lastActivity = lastActivityOf(facts);
  const firstPurchase = [...facts.purchases].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  )[0];
  const firstForm = [...facts.forms].sort((a, b) => a.at.getTime() - b.at.getTime())[0];
  const since = customer.addedByHand
    ? { at: facts.createdAt, how: "добавлено вручную" }
    : firstPurchase && (!firstForm || firstPurchase.at <= firstForm.at)
      ? {
          at: firstPurchase.at,
          how: firstPurchase.invitation ? "по приглашению" : "с первой покупки",
        }
      : firstForm
        ? { at: firstForm.at, how: "из анкеты" }
        : { at: facts.createdAt, how: "запись в базе" };

  const sources = [
    ...answers.map(({ answer, title }) => ({
      at: answer.submittedAt,
      country: answer.country,
      fullName: answer.fullName,
      instagram: answer.instagramUsername,
      source: `анкета ${title}`,
      telegram: answer.telegramUsername,
    })),
    ...bought
      .filter((purchase) => purchase.customerFullNameSnapshot !== ERASED_PERSON_NAME)
      .map((purchase) => ({
        at: purchase.succeededAt ?? purchase.firstSeenAt,
        country: purchase.customerCountrySnapshot,
        fullName: purchase.customerFullNameSnapshot,
        instagram: purchase.customerInstagramUsernameSnapshot,
        source: purchase.source === "admin_offer_link" ? "приглашение" : "оплата",
        telegram: purchaseTelegram(purchase),
      })),
    ...joins.map((join) => ({
      at: join.boundAt,
      country: null,
      fullName: null,
      instagram: null,
      source: "вход в чат",
      telegram: join.telegramUsername,
    })),
    ...others.map((record) => ({
      at: record.createdAt,
      country: record.country,
      fullName: record.fullName,
      instagram: record.instagramUsername,
      source: "присоединённая запись",
      telegram: record.telegramUsername,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const own = {
    country: customer.country?.trim() || null,
    fullName: customer.fullName?.trim() || null,
    instagram: customer.instagramUsername?.trim().replace(/^@+/u, "") || null,
    telegram: customer.telegramUsername?.trim().replace(/^@+/u, "") || null,
  };
  const choices: PersonFieldChoice[] = [];
  for (const field of ["fullName", "instagram", "telegram", "country"] as const) {
    const seen = new Set([own[field] ? choiceKey(own[field]) : ""]);
    const options: PersonAlternative[] = [];
    for (const source of sources) {
      const raw = source[field]?.trim();
      if (!raw) continue;
      if (
        (field === "instagram" || field === "telegram") &&
        !isNetworkHandle(field, raw)
      ) {
        continue;
      }
      const key = choiceKey(raw);
      if (seen.has(key) || dismissed.has(`${field}:${key}`)) continue;
      seen.add(key);
      options.push({
        atIso: source.at.toISOString(),
        source: source.source,
        value:
          field === "instagram" || field === "telegram" ? raw.replace(/^@+/u, "") : raw,
      });
    }
    if (options.length) choices.push({ current: own[field], field, options });
  }

  const buyer = isBuyer(facts);
  return {
    addedByHand: customer.addedByHand,
    choices,
    contacts: { ...own, email: customer.normalizedEmail },
    country: own.country,
    keptReason: buyer ? null : customer.keptReason,
    keptUntilIso: buyer
      ? null
      : keptUntilOf(lastActivity, customer.keptUntil).toISOString(),
    id: customer.id,
    lastActivity: { atIso: lastActivity.at.toISOString(), what: lastActivity.what },
    linked,
    markIds,
    note: customer.note,
    since: { atIso: since.at.toISOString(), how: since.how },
    telegramOnly: !customer.normalizedEmail && Boolean(customer.telegramUserId),
  };
};

const keptOf = (rows: { keptReason: string | null; keptUntil: Date | null }[]) => {
  const kept = rows
    .filter((row) => row.keptUntil !== null)
    .sort((a, b) => b.keptUntil!.getTime() - a.keptUntil!.getTime())[0];
  return { keptReason: kept?.keptReason ?? null, keptUntil: kept?.keptUntil ?? null };
};

/**
 * The card's history: the admin's entries and the person's steps on the site, read from
 * where they live. A letter comes from the mailing lists (12 months), a chat join from
 * the Telegram binding, an end of access from the cycle's end or the right's expiry.
 */
const readPersonHistory = async (
  db: Executor,
  input: {
    answerRows: Array<{
      answer: typeof signupAnswers.$inferSelect;
      roundLabel: string;
      titleEn: string;
      titleRu: string | null;
    }>;
    bindingRows: Array<{
      boundAt: Date;
      entitlementId: string | null;
      id: string;
      purchaseId: string;
    }>;
    bought: (typeof purchases.$inferSelect)[];
    customerIds: string[];
    customerRows: (typeof customers.$inferSelect)[];
    leadRows: Array<{
      campaignKey: string;
      createdAt: Date;
      id: string;
      sentAt: Date | null;
      status: string;
    }>;
    now: Date;
    paidAnswers: Set<string>;
    purchaseTitle: (purchase: typeof purchases.$inferSelect) => string;
    traceRows: (typeof customerFormTraces.$inferSelect)[];
  },
): Promise<HistoryItem[]> => {
  const { bought, now } = input;
  const purchaseIds = bought.map((purchase) => purchase.id);
  const rights = purchaseIds.length
    ? await db
        .select({
          accessKey: accessEntitlements.accessKey,
          expiresAt: accessEntitlements.expiresAt,
          id: accessEntitlements.id,
          purchaseId: accessEntitlements.purchaseId,
        })
        .from(accessEntitlements)
        .where(inArray(accessEntitlements.purchaseId, purchaseIds))
    : [];
  const cohortIds = unique([
    ...bought.map((purchase) => purchase.onlineGroupCohortId),
    ...input.leadRows
      .filter((lead) => lead.campaignKey.startsWith("cohort_invite:"))
      .map((lead) => lead.campaignKey.slice("cohort_invite:".length)),
  ]).filter((id) => /^[0-9a-f-]{36}$/iu.test(id));
  const cohorts = cohortIds.length
    ? await db
        .select({
          accessEndsAt: onlineGroupCohorts.accessEndsAt,
          id: onlineGroupCohorts.id,
          title: onlineGroupCohorts.title,
        })
        .from(onlineGroupCohorts)
        .where(inArray(onlineGroupCohorts.id, cohortIds))
    : [];
  const cohortById = new Map(cohorts.map((cohort) => [cohort.id, cohort]));
  const cohortTitles = new Map(cohorts.map((cohort) => [cohort.id, cohort.title]));
  const purchaseById = new Map(bought.map((purchase) => [purchase.id, purchase]));
  const rightById = new Map(rights.map((right) => [right.id, right]));
  const paid = bought.filter((purchase) => purchase.outcome === "succeeded");
  const isHub = (accessKey: string | undefined) => accessKey === "inspiration-hub";
  const titleOf = (purchase: typeof purchases.$inferSelect | undefined) =>
    !purchase
      ? "Доступ"
      : (purchase.onlineGroupCohortId &&
          cohortById.get(purchase.onlineGroupCohortId)?.title) ||
        input.purchaseTitle(purchase);

  // A cycle ends once for everyone in it; other rights end by their own date.
  const cycleEnds = new Map<string, { at: Date; id: string; title: string }>();
  for (const purchase of paid) {
    const cohort = purchase.onlineGroupCohortId
      ? cohortById.get(purchase.onlineGroupCohortId)
      : undefined;
    if (cohort?.accessEndsAt && cohort.accessEndsAt <= now) {
      cycleEnds.set(cohort.id, {
        at: cohort.accessEndsAt,
        id: cohort.id,
        title: cohort.title,
      });
    }
  }
  const rightEnds = rights.flatMap((right) => {
    const purchase = purchaseById.get(right.purchaseId);
    if (!right.expiresAt || right.expiresAt > now) return [];
    if (purchase?.outcome !== "succeeded") return [];
    // A cycle's own chat ends with the cycle above.
    if (!isHub(right.accessKey) && purchase.onlineGroupCohortId) return [];
    return [
      {
        at: right.expiresAt,
        id: right.id,
        title: isHub(right.accessKey) ? "Inspiration Hub" : titleOf(purchase),
      },
    ];
  });
  const unsubscribed = input.leadRows.filter(
    (lead) => lead.campaignKey === "unsubscribed" || lead.status === "blocked",
  );

  const facts: HistoryFacts = {
    accessEnds: [...cycleEnds.values(), ...rightEnds],
    addedByHand: input.customerRows
      .filter((row) => row.addedByHand)
      .map((row) => row.createdAt),
    chatJoins: input.bindingRows.map((binding) => ({
      at: binding.boundAt,
      id: binding.id,
      title: isHub(
        binding.entitlementId
          ? rightById.get(binding.entitlementId)?.accessKey
          : undefined,
      )
        ? "Inspiration Hub"
        : titleOf(purchaseById.get(binding.purchaseId)),
    })),
    forms: [
      ...input.answerRows.map((row) => ({
        answerId: row.answer.id,
        at: row.answer.submittedAt,
        form: row.titleRu ?? row.titleEn,
        formId: row.answer.formId,
        note: row.answer.note,
        paid: input.paidAnswers.has(row.answer.id),
        removedAt: null,
        round: row.roundLabel,
      })),
      ...input.traceRows.map((trace) => ({
        answerId: null,
        at: trace.submittedAt,
        form: trace.formTitle,
        formId: null,
        note: null,
        paid: trace.paid,
        removedAt: trace.removedAt,
        round: trace.roundLabel,
      })),
    ],
    letters: input.leadRows
      .filter(
        (lead) =>
          lead.status === "sent" &&
          lead.sentAt &&
          lead.campaignKey !== "unsubscribed" &&
          !lead.campaignKey.endsWith(":test"),
      )
      .map((lead) => ({
        at: lead.sentAt!,
        id: lead.id,
        title: historyLetterTitle(lead.campaignKey, cohortTitles),
      })),
    purchases: bought.map((purchase) => ({
      at: purchase.succeededAt ?? purchase.firstSeenAt,
      id: purchase.id,
      invitation: purchase.source === "admin_offer_link",
      paymentIntentId: purchase.paymentIntentId,
      paysInvitation: purchase.settlesInvitationId !== null,
      succeeded: purchase.outcome === "succeeded",
      title: input.purchaseTitle(purchase),
    })),
    unsubscribedAt: unsubscribed.length
      ? new Date(Math.min(...unsubscribed.map((lead) => lead.createdAt.getTime())))
      : null,
  };
  const entries = await readHistoryEntries(db, input.customerIds);
  return sortHistory([...entries, ...historyEventsOf(facts)]);
};

/** The person's card in the admin, or null when the site keeps nothing about them. */
export const readPersonCard = async (
  key: PersonKey,
  rawKey: string,
  now = new Date(),
): Promise<PersonCard | null> => {
  const db = getDatabase();
  const records = await collectPersonRecords(db, key);
  if (!isKnownPerson(records)) return null;

  const customerRows = await db
    .select()
    .from(customers)
    .where(anyOf(within(customers.id, records.customerIds)));
  const purchaseRows = await db
    .select({ invoiceNumber: invoices.invoiceNumber, purchase: purchases })
    .from(purchases)
    .leftJoin(invoices, eq(invoices.purchaseId, purchases.id))
    .where(anyOf(within(purchases.id, records.purchaseIds)))
    .orderBy(desc(purchases.firstSeenAt));
  const bindingRows = await db
    .select({
      boundAt: telegramUserBindings.boundAt,
      entitlementId: telegramUserBindings.entitlementId,
      id: telegramUserBindings.id,
      purchaseId: telegramUserBindings.purchaseId,
      telegramUsername: telegramUserBindings.telegramUsername,
    })
    .from(telegramUserBindings)
    .where(anyOf(within(telegramUserBindings.purchaseId, records.purchaseIds)));
  const answerRows = await db
    .select({
      answer: signupAnswers,
      round: {
        archivedAt: signupFormRounds.archivedAt,
        openedAt: signupFormRounds.openedAt,
        productId: signupForms.productId,
      },
      roundLabel: signupFormRounds.label,
      titleEn: signupForms.titleEn,
      titleRu: signupForms.titleRu,
    })
    .from(signupAnswers)
    .innerJoin(signupForms, eq(signupForms.id, signupAnswers.formId))
    .innerJoin(signupFormRounds, eq(signupFormRounds.id, signupAnswers.roundId))
    .where(anyOf(within(signupAnswers.id, records.answerIds)))
    .orderBy(desc(signupAnswers.submittedAt));
  const leadRows = await db
    .select({
      campaignKey: emailCampaignLeads.campaignKey,
      createdAt: emailCampaignLeads.createdAt,
      id: emailCampaignLeads.id,
      name: emailCampaignLeads.fullName,
      sentAt: emailCampaignLeads.emailSentAt,
      status: emailCampaignLeads.emailSendStatus,
    })
    .from(emailCampaignLeads)
    .where(anyOf(within(emailCampaignLeads.id, records.leadIds)));
  const obstacles = await findErasureObstacles(db, records, now);
  const sameTelegram = new Map(
    (await listSameTelegramPurchases(db, records)).map(({ key: other, label }) => [
      other,
      { key: other, label },
    ]),
  );
  // «Оплачено» is read live per round, the way the answers table reads it.
  const paidAnswers = new Set<string>();
  for (const row of answerRows) {
    const [paid] = await db
      .select({ paid: signupAnswerIsPaid(row.round) })
      .from(signupAnswers)
      .where(eq(signupAnswers.id, row.answer.id));
    if (paid?.paid) paidAnswers.add(row.answer.id);
  }
  const traceRows = await db
    .select()
    .from(customerFormTraces)
    .where(anyOf(within(customerFormTraces.customerId, records.customerIds)))
    .orderBy(desc(customerFormTraces.submittedAt));
  const answers = answerRows.map((row) => row.answer);
  const bought = purchaseRows.map((row) => row.purchase);
  const purchaseTitle = (purchase: (typeof bought)[number]) =>
    (purchase.offerExternalId ? getAdminPurchaseLine(purchase.offerExternalId) : null) ??
    purchase.purchaseItemSnapshot ??
    purchase.productTitleSnapshot ??
    "Без названия";
  const forms: PersonFormLine[] = [
    ...answerRows.map((row) => ({
      atIso: row.answer.submittedAt.toISOString(),
      form: row.titleRu ?? row.titleEn,
      paid: paidAnswers.has(row.answer.id),
      removedIso: null,
      round: row.roundLabel,
    })),
    ...traceRows.map((trace) => ({
      atIso: trace.submittedAt.toISOString(),
      form: trace.formTitle,
      paid: trace.paid,
      removedIso: trace.removedAt.toISOString(),
      round: trace.roundLabel,
    })),
  ].sort((a, b) => b.atIso.localeCompare(a.atIso));
  const groups = await readClientGroups(db);
  const rootId = records.customerIds[0] ? groups.rootOf(records.customerIds[0]) : null;
  const customer =
    customerRows.find((row) => row.id === rootId) ?? customerRows[0] ?? null;
  const markRows = records.customerIds.length
    ? await db
        .selectDistinct({ markId: customerMarkLinks.markId })
        .from(customerMarkLinks)
        .where(inArray(customerMarkLinks.customerId, records.customerIds))
    : [];
  // A joined person came in with their first record; the admin's latest keep holds.
  const handAdded = customerRows.every((row) => row.addedByHand);
  const firstRecordAt = new Date(
    Math.min(...customerRows.map((row) => row.createdAt.getTime())),
  );
  const linked = customerRows
    .filter((row) => row.id !== customer?.id)
    .map((row) => ({
      email: row.normalizedEmail,
      key: `customer:${row.id}`,
      name: row.fullName?.trim() || row.normalizedEmail || "Без имени",
      purchases: bought.filter(
        (purchase) =>
          purchase.outcome === "succeeded" &&
          purchase.settlesInvitationId === null &&
          (purchase.customerId === row.id ||
            (row.normalizedEmail !== null &&
              purchase.customerEmailSnapshot?.trim().toLowerCase() ===
                row.normalizedEmail)),
      ).length,
    }));
  const dismissedRows = records.customerIds.length
    ? await db
        .select({
          field: customerDismissedValues.field,
          value: customerDismissedValues.value,
        })
        .from(customerDismissedValues)
        .where(inArray(customerDismissedValues.customerId, records.customerIds))
    : [];
  const client = customer
    ? describeClient({
        dismissed: new Set(dismissedRows.map((row) => `${row.field}:${row.value}`)),
        joins: bindingRows,
        linked,
        others: customerRows.filter((row) => row.id !== customer.id),
        markIds: markRows.map((row) => row.markId),
        answers: answerRows.map((row) => ({
          answer: row.answer,
          title: row.titleRu ?? row.titleEn,
        })),
        customer: { ...customer, ...keptOf(customerRows), addedByHand: handAdded },
        facts: {
          addedByHand: handAdded,
          createdAt: firstRecordAt,
          forms: forms.map((line) => ({
            at: new Date(line.atIso),
            formId: null,
            formTitle: line.form,
            round: line.round,
          })),
          purchases: bought.map((purchase) => ({
            at: purchase.succeededAt ?? purchase.firstSeenAt,
            cohortId: purchase.onlineGroupCohortId,
            cohortTitle: null,
            invitation: purchase.source === "admin_offer_link",
            offerExternalId: purchase.offerExternalId,
            paysInvitation: purchase.settlesInvitationId !== null,
            succeeded: purchase.outcome === "succeeded",
            title: purchaseTitle(purchase),
          })),
        },
        purchases: bought,
      })
    : null;

  const history = await readPersonHistory(db, {
    answerRows,
    bindingRows,
    bought,
    customerIds: records.customerIds,
    customerRows,
    leadRows,
    now,
    paidAnswers,
    purchaseTitle,
    traceRows,
  });

  return {
    ...obstacles,
    history,
    answers: answerRows.map((row) => ({
      atIso: row.answer.submittedAt.toISOString(),
      id: row.answer.id,
      title: `${row.titleRu ?? row.titleEn}, набор «${row.roundLabel}»`,
    })),
    client,
    emails: records.emails,
    forms,
    // A client shows the card's own handles; the others are among its choices.
    instagram: client
      ? unique([client.contacts.instagram])
      : unique(
          [
            ...bought.map((row) => row.customerInstagramUsernameSnapshot),
            ...answers.map((row) => row.instagramUsername),
          ]
            .filter((value) => isNetworkHandle("instagram", value))
            .map(handle),
        ),
    // A joined record opens the person it was joined to.
    key: key.kind === "customer" && customer ? `customer:${customer.id}` : rawKey,
    mailings: leadRows.filter((row) => row.status !== "blocked").length,
    names: unique([
      ...bought.map((row) => row.customerFullNameSnapshot?.trim()),
      ...customerRows.map((row) => row.fullName?.trim()),
      ...answers.map((row) => row.fullName.trim()),
      ...leadRows.map((row) => row.name.trim()),
    ]),
    purchases: purchaseRows.map(({ invoiceNumber, purchase }) => ({
      amountLabel: formatMinorAmount(purchase.amountMinor, purchase.currency),
      atIso: (purchase.succeededAt ?? purchase.firstSeenAt).toISOString(),
      id: purchase.id,
      invoiceNumber: invoiceNumber ?? "",
      label: purchaseLabel(purchase),
      paid: purchase.outcome === "succeeded",
      paymentIntentId: purchase.paymentIntentId,
      title: purchase.settlesInvitationId
        ? `${purchaseTitle(purchase)} (оплата приглашения)`
        : purchaseTitle(purchase),
    })),
    sameTelegram: [...sameTelegram.values()],
    telegram: client
      ? unique([client.contacts.telegram])
      : unique(
          [
            ...bindingRows.map((row) => row.telegramUsername),
            ...bought.map(purchaseTelegram),
            ...answers.map((row) => row.telegramUsername),
          ]
            .filter((value) => isNetworkHandle("telegram", value))
            .map(handle),
        ),
    unsubscribed: leadRows.some((row) => row.status === "blocked"),
  };
};
