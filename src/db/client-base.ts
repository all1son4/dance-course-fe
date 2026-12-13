import { isNull, sql } from "drizzle-orm";

import {
  type ClientFacts,
  type ClientFilterOption,
  type ClientHighlight,
  filterOptionsOf,
  firstSeenOf,
  highlightOf,
  isBuyer,
  keptUntilOf,
  lastActivityOf,
  purchaseCountOf,
  SOON_DELETED_DAYS,
} from "@/lib/admin/client-base";
import { ERASED_PERSON_NAME } from "@/lib/admin/person-key";
import { getAdminPurchaseLine } from "@/lib/sellable-products-localization";
import { DAY_MS } from "@/lib/time";

import { getDatabase } from "./client";
import { type ClientMark, listClientMarks } from "./client-tools";
import { customerMarkLinks, customers } from "./schema";

/*
 * «Клиенты»: the whole base at once — a few hundred people, filtered and sorted in
 * the browser. A person is a customer record; purchases of older rows tied only by
 * email count too, as on «Мой доступ».
 */

export type ClientListRow = {
  buyer: boolean;
  /** Without a purchase: the day the nightly cleanup erases them (owner, 2026-12-12). */
  deletesOnIso: string | null;
  /** Anna's reason when she kept them one more year. */
  keptReason: string | null;
  /** Their day comes within the month: listed in «Скоро удалятся». */
  soon: boolean;
  country: string | null;
  email: string | null;
  filters: string[];
  instagram: string | null;
  key: string;
  lastActivityIso: string;
  markIds: string[];
  name: string;
  /** What the list says of them: the last purchase, invitation, form or arrival. */
  highlight: ClientHighlight;
  purchases: number;
  /** When the person came into the base, for «Новые в базе». */
  sinceIso: string;
  telegram: string | null;
};

export type ClientList = {
  clients: ClientListRow[];
  filters: ClientFilterOption[];
  marks: ClientMark[];
};

const handle = (value: string | null) => value?.trim().replace(/^@+/u, "") || null;

export async function listClientBase(now = new Date()): Promise<ClientList> {
  const soonHorizon = now.getTime() + SOON_DELETED_DAYS * DAY_MS;
  const db = getDatabase();
  const people = await db
    .select({
      addedByHand: customers.addedByHand,
      country: customers.country,
      createdAt: customers.createdAt,
      email: customers.normalizedEmail,
      fullName: customers.fullName,
      id: customers.id,
      instagram: customers.instagramUsername,
      keptReason: customers.keptReason,
      keptUntil: customers.keptUntil,
      telegram: customers.telegramUsername,
    })
    .from(customers)
    .where(isNull(customers.mergedIntoId));

  const purchaseRows = await db.execute<{
    at: Date;
    cohort_id: string | null;
    cohort_title: string | null;
    customer_id: string;
    item: string | null;
    name: string | null;
    offer_id: string | null;
    product_title: string | null;
    source: string;
    succeeded: boolean;
  }>(sql`
    SELECT c.id AS customer_id, p.source, p.outcome = 'succeeded' AS succeeded,
      coalesce(p.succeeded_at, p.first_seen_at) AS at,
      p.offer_external_id AS offer_id, p.purchase_item_snapshot AS item,
      p.product_title_snapshot AS product_title, p.online_group_cohort_id AS cohort_id,
      g.title AS cohort_title, nullif(btrim(p.customer_full_name_snapshot), '') AS name
    FROM purchases p
    JOIN customers c ON c.id = p.customer_id
      OR (p.customer_id IS NULL AND lower(btrim(p.customer_email_snapshot)) = c.normalized_email)
    LEFT JOIN online_group_cohorts g ON g.id = p.online_group_cohort_id
  `);

  const formRows = await db.execute<{
    at: Date;
    customer_id: string;
    form_id: string | null;
    form_title: string;
    name: string | null;
    round: string;
  }>(sql`
    SELECT a.customer_id, a.submitted_at AS at, f.id AS form_id,
      coalesce(f.title_ru, f.title_en) AS form_title, r.label AS round,
      nullif(btrim(a.full_name), '') AS name
    FROM signup_answers a
    JOIN signup_forms f ON f.id = a.form_id
    JOIN signup_form_rounds r ON r.id = a.round_id
    WHERE a.customer_id IS NOT NULL
    UNION ALL
    SELECT t.customer_id, t.submitted_at, t.form_id, t.form_title, t.round_label, NULL
    FROM customer_form_traces t
  `);

  const [marks, markLinks] = await Promise.all([
    listClientMarks(),
    db
      .select({
        customer_id: customerMarkLinks.customerId,
        mark_id: customerMarkLinks.markId,
      })
      .from(customerMarkLinks),
  ]);

  const byCustomer = <T extends { customer_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows)
      map.set(row.customer_id, [...(map.get(row.customer_id) ?? []), row]);
    return map;
  };
  const purchasesOf = byCustomer([...purchaseRows]);
  const formsOf = byCustomer([...formRows]);
  const marksOf = byCustomer(markLinks);
  const filters = new Map<string, string>();

  const clients = people.map((person): ClientListRow => {
    const bought = purchasesOf.get(person.id) ?? [];
    const answered = formsOf.get(person.id) ?? [];
    const facts: ClientFacts = {
      addedByHand: person.addedByHand,
      createdAt: person.createdAt,
      forms: answered.map((row) => ({
        at: new Date(row.at),
        formId: row.form_id,
        formTitle: row.form_title,
        round: row.round,
      })),
      purchases: bought.map((row) => ({
        at: new Date(row.at),
        cohortId: row.cohort_id,
        cohortTitle: row.cohort_title,
        invitation: row.source === "admin_offer_link",
        offerExternalId: row.offer_id,
        succeeded: row.succeeded,
        title:
          (row.offer_id ? getAdminPurchaseLine(row.offer_id) : null) ??
          row.item ??
          row.product_title ??
          "Без названия",
      })),
    };
    const options = filterOptionsOf(facts);
    for (const option of options) filters.set(option.key, option.label);
    const newestName = [...bought, ...answered]
      .filter((row) => row.name && row.name !== ERASED_PERSON_NAME)
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0]?.name;
    const telegram = handle(person.telegram);

    const buyer = isBuyer(facts);
    const activity = lastActivityOf(facts);
    const deletesOn = buyer ? null : keptUntilOf(activity, person.keptUntil);
    return {
      buyer,
      deletesOnIso: deletesOn?.toISOString() ?? null,
      soon: deletesOn !== null && deletesOn.getTime() <= soonHorizon,
      keptReason: buyer ? null : person.keptReason,
      country: person.country?.trim() || null,
      email: person.email,
      filters: options.map((option) => option.key),
      instagram: handle(person.instagram),
      key: `customer:${person.id}`,
      lastActivityIso: activity.at.toISOString(),
      markIds: (marksOf.get(person.id) ?? []).map((link) => link.mark_id),
      name:
        person.fullName?.trim() ||
        newestName ||
        (telegram ? `@${telegram}` : null) ||
        person.email ||
        "Без имени",
      highlight: highlightOf(facts),
      purchases: purchaseCountOf(facts),
      sinceIso: firstSeenOf(facts).toISOString(),
      telegram,
    };
  });

  return {
    clients: clients.sort((a, b) => b.lastActivityIso.localeCompare(a.lastActivityIso)),
    marks,
    filters: [...filters]
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "ru")),
  };
}
