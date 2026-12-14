import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";

import { choiceKey } from "@/lib/admin/client-input";

import { getDatabase } from "./client";
import { lockCustomerEmail } from "./client-from-answer";
import { readClientGroups } from "./client-groups";
import {
  customerDismissedValues,
  customerMarkLinks,
  customerMarks,
  customers,
} from "./schema";

/*
 * Anna's tools in the client base (owner decisions 2026-12-12): her note, her
 * marks, the contacts she corrects, people she adds by hand. Every input is
 * already normalized by `src/lib/admin/client-input.ts`; here only the rules the
 * database decides: one record per address, one mark per name.
 */

export type ClientContacts = {
  country: string | null;
  email: string | null;
  fullName: string;
  instagram: string | null;
  telegram: string | null;
};

export type ClientToolResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; details?: Record<string, string> };

const refuse = (error: string, details?: Record<string, string>) =>
  ({ error, ok: false, ...(details ? { details } : {}) }) as const;

/** The client that already holds this address, other than `exceptId`. */
const holderOf = async (
  db: Pick<ReturnType<typeof getDatabase>, "select">,
  email: string,
  exceptId: string | null,
) => {
  const [holder] = await db
    .select({ fullName: customers.fullName, id: customers.id })
    .from(customers)
    .where(
      and(
        eq(customers.normalizedEmail, email),
        exceptId ? ne(customers.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return holder ?? null;
};

const emailTaken = (holder: { fullName: string | null; id: string }) =>
  refuse("email_taken", { key: `customer:${holder.id}`, name: holder.fullName ?? "" });

/** The PostgreSQL error code, also when the query builder wraps the error (`cause`). */
const pgCode = (error: unknown): unknown => {
  for (let current = error, depth = 0; current && depth < 5; depth += 1) {
    if (typeof current !== "object") return undefined;
    if ("code" in current && typeof current.code === "string") return current.code;
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
};

const isUniqueViolation = (error: unknown) => pgCode(error) === "23505";

export async function saveClientNote(
  customerId: string,
  note: string,
  now = new Date(),
): Promise<ClientToolResult> {
  const rows = await getDatabase()
    .update(customers)
    .set({ note: note || null, updatedAt: now })
    .where(eq(customers.id, customerId))
    .returning({ id: customers.id });
  return rows.length ? { ok: true } : refuse("not_found");
}

/** Contacts as Anna corrects them; the purchases keep what was typed at payment. */
export async function updateClientContacts(
  customerId: string,
  contacts: ClientContacts,
  now = new Date(),
): Promise<ClientToolResult> {
  const email = contacts.email?.toLowerCase() ?? null;
  return getDatabase().transaction(async (tx) => {
    const [current] = await tx
      .select({ telegramUserId: customers.telegramUserId })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for("update");
    if (!current) return refuse("not_found");
    // Someone known only by a Telegram account keeps that account as a contact.
    if (!email && !contacts.instagram && !contacts.telegram && !current.telegramUserId) {
      return refuse("contact_required");
    }
    if (email) {
      await lockCustomerEmail(tx, email);
      const holder = await holderOf(tx, email, customerId);
      if (holder) return emailTaken(holder);
    }
    await tx
      .update(customers)
      .set({
        country: contacts.country,
        email,
        fullName: contacts.fullName,
        instagramUsername: contacts.instagram,
        normalizedEmail: email,
        telegramUsername: contacts.telegram,
        updatedAt: now,
      })
      .where(eq(customers.id, customerId));
    return { ok: true };
  });
}

export type ClientChoiceField = "country" | "fullName" | "instagram" | "telegram";

const isForeignKeyViolation = (error: unknown) => pgCode(error) === "23503";

/**
 * A value from a form, a payment, a chat join or a joined record put in the card
 * in place of what is there (the accept tick). The source keeps its own value.
 */
export async function takeClientValue(
  customerId: string,
  field: ClientChoiceField,
  value: string,
  now = new Date(),
): Promise<ClientToolResult> {
  const column = {
    country: "country",
    fullName: "fullName",
    instagram: "instagramUsername",
    telegram: "telegramUsername",
  } as const;
  const rows = await getDatabase()
    .update(customers)
    .set({ [column[field]]: value, updatedAt: now })
    .where(eq(customers.id, customerId))
    .returning({ id: customers.id });
  return rows.length ? { ok: true } : refuse("not_found");
}

/** A value Anna turned down (the cross): no longer offered for this person. */
export async function dismissClientValue(
  customerId: string,
  field: ClientChoiceField,
  value: string,
): Promise<ClientToolResult> {
  try {
    await getDatabase()
      .insert(customerDismissedValues)
      .values({ customerId, field, value: choiceKey(value) })
      .onConflictDoNothing();
    return { ok: true };
  } catch (error) {
    if (isForeignKeyViolation(error)) return refuse("not_found");
    throw error;
  }
}

/**
 * A person Anna adds herself: a name and at least one contact. Their 24 months
 * count from today. An address already in the base is refused with its holder.
 */
export async function addClientByHand(
  contacts: ClientContacts,
  now = new Date(),
): Promise<ClientToolResult<{ key: string }>> {
  const email = contacts.email?.toLowerCase() ?? null;
  if (!email && !contacts.instagram && !contacts.telegram) {
    return refuse("contact_required");
  }
  try {
    return await getDatabase().transaction(async (tx) => {
      if (email) {
        await lockCustomerEmail(tx, email);
        const holder = await holderOf(tx, email, null);
        if (holder) return emailTaken(holder);
      }
      const [created] = await tx
        .insert(customers)
        .values({
          addedByHand: true,
          country: contacts.country,
          createdAt: now,
          email,
          fullName: contacts.fullName,
          instagramUsername: contacts.instagram,
          normalizedEmail: email,
          telegramUsername: contacts.telegram,
          updatedAt: now,
        })
        .returning({ id: customers.id });
      return { key: `customer:${created!.id}`, ok: true as const };
    });
  } catch (error) {
    if (email && isUniqueViolation(error)) {
      const holder = await holderOf(getDatabase(), email, null);
      if (holder) return emailTaken(holder);
    }
    throw error;
  }
}

/**
 * «Оставить ещё на год» (owner's idea, 2026-12-12): kept a year from today, for the
 * reason Anna gives. Her keep is weaker than the person's own action, so it needs
 * one; a later own action of the person counts from that day again.
 */
export async function keepClientOneMoreYear(
  customerId: string,
  reason: string,
  now = new Date(),
): Promise<ClientToolResult> {
  const keptUntil = new Date(now);
  keptUntil.setUTCFullYear(keptUntil.getUTCFullYear() + 1);
  const rows = await getDatabase()
    .update(customers)
    .set({ keptReason: reason, keptUntil, updatedAt: now })
    .where(eq(customers.id, customerId))
    .returning({ id: customers.id });
  return rows.length ? { ok: true } : refuse("not_found");
}

/* ---------- Marks ---------- */

export type ClientMark = { id: string; label: string; position: number };

export async function listClientMarks(): Promise<ClientMark[]> {
  return getDatabase()
    .select({
      id: customerMarks.id,
      label: customerMarks.label,
      position: customerMarks.position,
    })
    .from(customerMarks)
    .orderBy(asc(customerMarks.position));
}

/**
 * Whether another mark already has this name, letter case aside. Compared here:
 * the index's `lower()` depends on the database's locale and may leave Cyrillic
 * letters as they are; the index stays as the last guard.
 */
const nameTaken = async (
  db: Pick<ReturnType<typeof getDatabase>, "select">,
  label: string,
  exceptId: string | null,
) => {
  const wanted = label.toLocaleLowerCase("ru");
  const rows = await db
    .select({ id: customerMarks.id, label: customerMarks.label })
    .from(customerMarks);
  return rows.some(
    (row) => row.id !== exceptId && row.label.toLocaleLowerCase("ru") === wanted,
  );
};

/** A new mark goes last; positions only grow, so a mark's colour never changes. */
export async function addClientMark(label: string): Promise<ClientToolResult> {
  try {
    return await getDatabase().transaction(async (tx) => {
      // One writer of marks at a time: the name check and the next position hold.
      await tx.execute(sql`LOCK TABLE ${customerMarks} IN SHARE ROW EXCLUSIVE MODE`);
      if (await nameTaken(tx, label, null)) return refuse("mark_exists");
      await tx.insert(customerMarks).values({
        label,
        position: sql`(SELECT coalesce(max(${customerMarks.position}), -1) + 1 FROM ${customerMarks})`,
      });
      return { ok: true as const };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return refuse("mark_exists");
    throw error;
  }
}

export async function renameClientMark(
  id: string,
  label: string,
): Promise<ClientToolResult> {
  try {
    return await getDatabase().transaction(async (tx) => {
      await tx.execute(sql`LOCK TABLE ${customerMarks} IN SHARE ROW EXCLUSIVE MODE`);
      if (await nameTaken(tx, label, id)) return refuse("mark_exists");
      const rows = await tx
        .update(customerMarks)
        .set({ label })
        .where(eq(customerMarks.id, id))
        .returning({ id: customerMarks.id });
      return rows.length ? { ok: true as const } : refuse("not_found");
    });
  } catch (error) {
    if (isUniqueViolation(error)) return refuse("mark_exists");
    throw error;
  }
}

/** Removing a mark takes its ticks with it (ON DELETE CASCADE). */
export async function deleteClientMark(id: string): Promise<ClientToolResult> {
  const rows = await getDatabase()
    .delete(customerMarks)
    .where(eq(customerMarks.id, id))
    .returning({ id: customerMarks.id });
  return rows.length ? { ok: true } : refuse("not_found");
}

export async function setClientMark(
  customerId: string,
  markId: string,
  on: boolean,
): Promise<ClientToolResult> {
  const db = getDatabase();
  if (!on) {
    // A joined person's mark may sit on any of their records: it comes off all.
    const members = (await readClientGroups(db)).membersOf(customerId);
    await db
      .delete(customerMarkLinks)
      .where(
        and(
          inArray(customerMarkLinks.customerId, members),
          eq(customerMarkLinks.markId, markId),
        ),
      );
    return { ok: true };
  }
  try {
    await db
      .insert(customerMarkLinks)
      .values({ customerId, markId })
      .onConflictDoNothing();
    return { ok: true };
  } catch (error) {
    // A mark or a person removed meanwhile: nothing to tick.
    if (isForeignKeyViolation(error)) return refuse("not_found");
    throw error;
  }
}
