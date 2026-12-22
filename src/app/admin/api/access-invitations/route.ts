import { eq } from "drizzle-orm";
import { revalidateTag } from "next/cache";

import { formatPrice, type SellableProductPrices } from "@/constants/sellable-products";
import {
  findInvitationContactHint,
  findInvitationDuplicates,
  type InvitationJournalEntry,
  listAccessInvitations,
  setAdminJournalArchived,
} from "@/db/access-invitations";
import { getDatabase } from "@/db/client";
import { telegramChats } from "@/db/schema";
import { getSellableProductsWithDatabaseCommercialData } from "@/db/sellable-products";
import { changeInvitationPayment } from "@/lib/access-invitations/checkout";
import { describeInvitationJournalEntry } from "@/lib/access-invitations/journal";
import { buildInvitationUrl } from "@/lib/access-invitations/link";
import { buildInvitationPayUrl } from "@/lib/access-invitations/pay-link";
import { isInvitationPayment } from "@/lib/access-invitations/payment";
import {
  getInvitationProduct,
  issueAccessInvitation,
  recheckInvitationMembership,
  resendAccessInvitation,
  resolveInvitationTarget,
  revokeAccessInvitation,
  sendInvitationLinks,
} from "@/lib/access-invitations/service";
import { readAdminWrite, refuseAdminRead } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { formatMinorAmount } from "@/lib/minor-amount";
import { logSafeError } from "@/lib/safe-error-log";
import { SIGNUP_FORMS_CACHE_TAG } from "@/lib/signup-forms/public-links";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 8 * 1024;

type Scope = "group" | "hub";
type InvitationBody = {
  action?: string;
  confirmDuplicates?: boolean;
  email?: string;
  firstName?: string;
  kind?: string;
  lastName?: string;
  locale?: string;
  note?: string;
  payment?: string;
  product?: string;
  purchaseId?: string;
};

/** The seats of an open sign-up form are counted by what is paid: show them at once. */
const expireSignupForms = () => revalidateTag(SIGNUP_FORMS_CACHE_TAG, { expire: 0 });

const readScope = (value: string | null): Scope => (value === "hub" ? "hub" : "group");

const iso = (value: Date | null) => value?.toISOString() ?? null;

/** Today's catalogue prices by offer: what a pay link charges. */
type OfferPrices = Map<string, SellableProductPrices>;

const loadOfferPrices = async (): Promise<OfferPrices> =>
  new Map(
    (await getSellableProductsWithDatabaseCommercialData()).flatMap((product) =>
      product.offers.map((offer) => [offer.id, offer.prices] as const),
    ),
  );

/**
 * One journal row as the admin shows it; a renewal carries a fresh page link to copy,
 * an invitation awaiting its money its pay link and today's price.
 */
const serializeEntry = (entry: InvitationJournalEntry, offerPrices: OfferPrices) => {
  const inviteEmails = entry.emails.filter((email) => email.key.includes(":invite:"));
  const latestInvite = inviteEmails.at(-1) ?? null;
  const linksEmails = entry.emails.filter((email) => email.key.includes(":links"));
  const latestLinks = linksEmails.at(-1) ?? null;
  const view = describeInvitationJournalEntry({
    ...entry,
    inviteEmailStatus: latestInvite?.status ?? null,
  });
  const used = entry.accesses.some(
    (access) => access.state === "member" || access.state === "left",
  );
  const awaitsMoney =
    entry.kind !== null && !entry.revoked && entry.payment === "awaiting";
  const prices = offerPrices.get(entry.offerExternalId);

  return {
    purchaseId: entry.purchaseId,
    kind: entry.kind,
    product: getInvitationProduct(entry.offerExternalId),
    offerLabel: entry.offerLabel,
    customerId: entry.customerId,
    fullName: entry.fullName,
    email: entry.email,
    locale: entry.locale,
    note: entry.note,
    payment: entry.payment,
    payUrl: awaitsMoney ? buildInvitationPayUrl(entry.purchaseId, entry.locale) : null,
    payPrice:
      awaitsMoney && prices
        ? `${formatPrice(prices.pln, "pln")} или ${formatPrice(prices.eur, "eur")}`
        : null,
    sitePayment: entry.sitePayment
      ? {
          state: entry.sitePayment.state,
          atIso: entry.sitePayment.at.toISOString(),
          amountLabel: formatMinorAmount(
            entry.sitePayment.amountMinor,
            entry.sitePayment.currency,
          ),
          invoiceNumber: entry.sitePayment.invoiceNumber,
        }
      : null,
    createdAt: entry.createdAt.toISOString(),
    cohortTitle: entry.cohortTitle,
    revoked: entry.revoked,
    telegramConfirmed: entry.telegramConfirmed,
    revocable:
      entry.kind !== null &&
      !entry.revoked &&
      !entry.telegramConfirmed &&
      !used &&
      entry.payment !== "paid_site",
    inviteEmail: latestInvite
      ? {
          status: latestInvite.status,
          sentAt: iso(latestInvite.sentAt),
          sends: inviteEmails.filter((email) => email.status === "sent").length,
        }
      : null,
    linksEmail: latestLinks
      ? {
          status: latestLinks.status,
          sentAt: iso(latestLinks.sentAt),
          sends: linksEmails.filter((email) => email.status === "sent").length,
        }
      : null,
    pageUrl:
      entry.kind === "renewal" && !entry.revoked
        ? buildInvitationUrl(entry.purchaseId, entry.locale)
        : null,
    ...view,
  };
};

export type AdminInvitationEntry = ReturnType<typeof serializeEntry>;

const TARGET_REFUSALS = {
  cohort_closed:
    "Текущий поток уже закрыт. Заведи следующий поток и переключи на него Online Group.",
  cohort_missing:
    "У чата текущего потока нет записи потока. Проверь Online Group → Потоки.",
  group_not_configured: "Поток не настроен: нужны активные чаты потока и библиотеки.",
  hub_not_configured: "Не выбран чат Inspiration Hub. Выбери его в настройках Hub.",
} as const;

const describeTarget = async (scope: Scope) => {
  const resolved = await resolveInvitationTarget(scope);
  if ("refusal" in resolved) {
    return { ready: false as const, problem: TARGET_REFUSALS[resolved.refusal] };
  }

  const { target } = resolved;
  const chatId = target.kind === "group" ? target.mainChatId : target.hubChatId;
  const [chat] = await getDatabase()
    .select({ title: telegramChats.title })
    .from(telegramChats)
    .where(eq(telegramChats.chatId, chatId))
    .limit(1);
  const chatTitle = chat?.title ?? chatId;

  return target.kind === "group"
    ? { ready: true as const, cohortTitle: target.cohortTitle, chatTitle }
    : { ready: true as const, cohortTitle: null, chatTitle };
};

export async function GET(request: Request) {
  const refused = await refuseAdminRead(request, {
    keyPrefix: "admin:access-invitations:read",
    limit: 60,
  });
  if (refused) return refused;

  const url = new URL(request.url);
  const scope = readScope(url.searchParams.get("scope"));
  const email = url.searchParams.get("email")?.trim().slice(0, 254) ?? "";

  try {
    if (email) {
      const resolved = await resolveInvitationTarget(scope);
      const cohortId =
        "target" in resolved && resolved.target.kind === "group"
          ? resolved.target.cohortId
          : null;
      const [hint, duplicates] = await Promise.all([
        findInvitationContactHint(email),
        findInvitationDuplicates({ cohortId, email }),
      ]);
      return jsonNoStore({ hint, duplicates });
    }

    const [target, entries, offerPrices] = await Promise.all([
      describeTarget(scope),
      listAccessInvitations({ scope }),
      loadOfferPrices(),
    ]);
    return jsonNoStore({
      target,
      entries: entries.map((entry) => serializeEntry(entry, offerPrices)),
    });
  } catch (error) {
    logSafeError("Failed to load admin access invitations", error);
    return jsonErrorNoStore("access_invitations_unavailable", { status: 500 });
  }
}

export async function POST(request: Request) {
  const write = await readAdminWrite<InvitationBody>(request, {
    keyPrefix: "admin:access-invitations",
    limit: 30,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    if (!body) return jsonErrorNoStore("invalid_request_body", { status: 400 });

    if (body.action === "issue") {
      const result = await issueAccessInvitation({
        confirmDuplicates: body.confirmDuplicates === true,
        email: body.email ?? "",
        firstName: body.firstName ?? "",
        kind: body.kind ?? "",
        lastName: body.lastName ?? "",
        locale: body.locale ?? "",
        note: body.note ?? "",
        payment: body.payment ?? "",
        product: body.product ?? "",
      });

      if (result.status === "invalid") {
        return jsonNoStore(
          { errorCode: "invalid_field", field: result.field },
          { status: 400 },
        );
      }
      if (result.status === "refused") {
        return jsonNoStore(
          { errorCode: "target_unavailable", problem: TARGET_REFUSALS[result.refusal] },
          { status: 409 },
        );
      }
      // Paid past the site: the person's sign-up answer counts as paid on the site too.
      if (body.payment === "paid_offsite") expireSignupForms();
      return jsonNoStore(result);
    }

    const purchaseId = body.purchaseId?.trim() ?? "";
    if (!/^[0-9a-f-]{36}$/u.test(purchaseId)) {
      return jsonErrorNoStore("invalid_purchase_id", { status: 400 });
    }

    if (body.action === "resend") {
      return jsonNoStore({ status: await resendAccessInvitation(purchaseId) });
    }
    if (body.action === "resend_links") {
      const result = await sendInvitationLinks(purchaseId, { checkLimit: false });
      return jsonNoStore({ status: result.status });
    }
    if (body.action === "archive" || body.action === "unarchive") {
      const changed = await setAdminJournalArchived({
        archived: body.action === "archive",
        purchaseId,
      });
      return jsonNoStore({ status: changed ? "done" : "not_found" });
    }
    if (body.action === "set_payment") {
      if (!isInvitationPayment(body.payment)) {
        return jsonErrorNoStore("invalid_request_body", { status: 400 });
      }
      const status = await changeInvitationPayment({ payment: body.payment, purchaseId });
      expireSignupForms();
      return jsonNoStore({ status });
    }
    if (body.action === "recheck") {
      return jsonNoStore(await recheckInvitationMembership(purchaseId));
    }
    if (body.action === "revoke") {
      return jsonNoStore({ status: await revokeAccessInvitation(purchaseId) });
    }

    return jsonErrorNoStore("invalid_action", { status: 400 });
  } catch (error) {
    logSafeError("Failed to change an admin access invitation", error);
    return jsonErrorNoStore("access_invitation_failed", { status: 500 });
  }
}
