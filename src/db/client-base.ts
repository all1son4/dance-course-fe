import { sql } from "drizzle-orm";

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
import type { HistoryChannel } from "@/lib/admin/client-history";
import { ERASED_PERSON_NAME } from "@/lib/admin/person-key";
import { getAdminPurchaseLine } from "@/lib/sellable-products-localization";
import { DAY_MS } from "@/lib/time";

import { getDatabase } from "./client";
import { buildClientGroups } from "./client-groups";
import { readLastContacts } from "./client-history";
import { type ClientMark, listClientMarks } from "./client-tools";
import { customerMarkLinks, customers } from "./schema";

/*
 * «Клиенты»: the whole base at once — a few hundred people, filtered and sorted in
 * the browser. A person is a customer record; purchases of older rows tied only by
 * email count too, as on «Мой доступ».
 */

export type ClientListRow = {
  buyer: boolean;
  /** Without a purchase: the day the nightly cleanup erases them. */
  deletesOnIso: string | null;
  /** Addresses of records joined to this person beyond the shown one. */
  otherEmails: string[];
  /** The admin's reason for keeping them one more year. */
  keptReason: string | null;
  /** Their day comes within the month: listed in «Скоро удалятся». */
  soon: boolean;
  country: string | null;
  email: string | null;
  filters: string[];
  instagram: string | null;
  key: string;
  lastActivityIso: string;
  /** The admin's latest history entry about them: the «Связь» line. */
  lastContact: { channel: HistoryChannel; day: string } | null;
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
      mergedIntoId: customers.mergedIntoId,
      telegram: customers.telegramUsername,
    })
    .from(customers);
  // A person is a main record with the records joined to it (client-groups.ts).
  const groups = buildClientGroups(people);
  const recordById = new Map(people.map((person) => [person.id, person]));

  const purchaseRows = await db.execute<{
    at: Date;
    cohort_id: string | null;
    cohort_title: string | null;
    customer_id: string;
    item: string | null;
    name: string | null;
    offer_id: string | null;
    pays_invitation: boolean;
    product_title: string | null;
    source: string;
    succeeded: boolean;
  }>(sql`
    SELECT c.id AS customer_id, p.source, p.outcome = 'succeeded' AS succeeded,
      p.settles_invitation_id IS NOT NULL AS pays_invitation,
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

  const [marks, markLinks, lastContacts] = await Promise.all([
    listClientMarks(),
    db
      .select({
        customer_id: customerMarkLinks.customerId,
        mark_id: customerMarkLinks.markId,
      })
      .from(customerMarkLinks),
    readLastContacts(db),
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

  const roots = people.filter((person) => groups.rootOf(person.id) === person.id);
  const clients = roots.map((person): ClientListRow => {
    const members = groups.membersOf(person.id);
    const ofGroup = <T>(map: Map<string, T[]>) =>
      members.flatMap((id) => map.get(id) ?? []);
    const bought = ofGroup(purchasesOf);
    const answered = ofGroup(formsOf);
    const records = members.flatMap((id) => recordById.get(id) ?? []);
    // The person came in with their first record; the admin's keep holds to its latest
    // day.
    const createdAt = new Date(
      Math.min(...records.map((row) => row.createdAt.getTime())),
    );
    const kept = records
      .filter((row) => row.keptUntil !== null)
      .sort((a, b) => b.keptUntil!.getTime() - a.keptUntil!.getTime())[0];
    const keptUntil = kept?.keptUntil ?? null;
    const other = (field: "instagram" | "telegram" | "country") =>
      person[field]?.trim() ||
      members.map((id) => recordById.get(id)?.[field]?.trim()).find(Boolean) ||
      null;
    const facts: ClientFacts = {
      addedByHand: records.every((row) => row.addedByHand),
      createdAt,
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
        paysInvitation: row.pays_invitation,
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
    const telegram = handle(other("telegram"));
    const emails = groups.emailsOf(person.id);

    const buyer = isBuyer(facts);
    const activity = lastActivityOf(facts);
    const deletesOn = buyer ? null : keptUntilOf(activity, keptUntil);
    return {
      buyer,
      deletesOnIso: deletesOn?.toISOString() ?? null,
      soon: deletesOn !== null && deletesOn.getTime() <= soonHorizon,
      keptReason: buyer ? null : (kept?.keptReason ?? null),
      country: other("country"),
      email: person.email ?? emails[0] ?? null,
      otherEmails: emails.filter((email) => email !== (person.email ?? emails[0])),
      filters: options.map((option) => option.key),
      instagram: handle(other("instagram")),
      key: `customer:${person.id}`,
      lastActivityIso: activity.at.toISOString(),
      lastContact:
        members
          .flatMap((id) => lastContacts.get(id) ?? [])
          .sort((a, b) => b.day.localeCompare(a.day))[0] ?? null,
      markIds: [...new Set(ofGroup(marksOf).map((link) => link.mark_id))],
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
