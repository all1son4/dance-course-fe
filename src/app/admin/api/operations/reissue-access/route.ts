import { findPaymentRecordByIntentIdFromDatabase } from "@/db/payment-records";
import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";
import { ensureTelegramAccessLinkForPayment } from "@/lib/telegram/access";
import { isStandardTelegramLinkPayment } from "@/lib/telegram/channel-access-rules";
import { ensureOnlineGroupAccessForPayment } from "@/lib/telegram/online-group-access";
import type { OnlineGroupAccessKey } from "@/lib/telegram/online-group-access-records";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;

type ReissueAccessBody = {
  paymentIntentId?: unknown;
};

// Keyed by the domain union so adding an access key fails typecheck here
// until it gets a display name.
const ONLINE_GROUP_ACCESS_LABELS: Record<OnlineGroupAccessKey, string> = {
  "inspiration-hub": "Inspiration Hub",
  "main-group": "Основной чат",
};

export async function POST(request: Request) {
  const write = await readAdminWrite<ReissueAccessBody>(request, {
    keyPrefix: "admin:reissue-access",
    limit: 10,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    const paymentIntentId =
      typeof body?.paymentIntentId === "string" ? body.paymentIntentId.trim() : "";

    if (!paymentIntentId) {
      return jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    const paymentRecord = await findPaymentRecordByIntentIdFromDatabase(paymentIntentId);

    if (!paymentRecord) {
      return jsonErrorNoStore("purchase_not_found", { status: 404 });
    }

    // The ensure helpers return an empty result for unpaid purchases; refusing
    // here keeps the admin from reading that as a Telegram failure.
    if (paymentRecord.outcome !== "succeeded") {
      return jsonErrorNoStore("purchase_not_succeeded", { status: 409 });
    }

    // A used or burnt invite of a running access is replaced by a fresh one.
    const onlineGroupAccess = await ensureOnlineGroupAccessForPayment(paymentRecord, {
      reissue: true,
    });

    if (onlineGroupAccess) {
      const links = onlineGroupAccess
        .filter((access) => access.accessUrl)
        .map((access) => ({
          accessKey: access.accessKey,
          accessUrl: access.accessUrl,
          label: ONLINE_GROUP_ACCESS_LABELS[access.accessKey] ?? access.accessKey,
          tokenExpiresAt: access.tokenExpiresAt,
        }));
      const status =
        links.length === 0
          ? "no_links"
          : links.length < onlineGroupAccess.length
            ? "partial"
            : "ready";

      return jsonNoStore({ links, status });
    }

    if (!isStandardTelegramLinkPayment(paymentRecord)) {
      return jsonNoStore({ links: [], status: "not_applicable" });
    }

    const accessLink = await ensureTelegramAccessLinkForPayment(
      paymentRecord.payment_intent_id,
    );

    if (accessLink.status !== "ready") {
      return jsonNoStore({ links: [], status: "no_links" });
    }

    return jsonNoStore({
      links: [
        {
          accessKey: "primary",
          accessUrl: accessLink.accessUrl,
          label: "Ссылка на доступ",
          tokenExpiresAt: accessLink.tokenExpiresAt,
        },
      ],
      status: "ready",
    });
  } catch (error) {
    logSafeError("Failed to reissue access links from admin", error);
    return jsonErrorNoStore("reissue_access_failed", { status: 500 });
  }
}
