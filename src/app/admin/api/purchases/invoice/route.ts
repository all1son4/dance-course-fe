import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore } from "@/lib/http-security";
import { readInvoiceCopy } from "@/lib/invoices/admin-invoice-copy";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;

const REFUSALS = {
  invoice_buyer_erased: 409,
  invoice_missing: 409,
  purchase_not_found: 404,
} as const;

/** «Покупки» and a client's card: the invoice the buyer received, as a PDF to keep. */
export async function POST(request: Request) {
  const write = await readAdminWrite<{ paymentIntentId?: unknown }>(request, {
    keyPrefix: "admin:purchase-invoice",
    limit: 30,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;

  try {
    const paymentIntentId =
      typeof write.body.paymentIntentId === "string"
        ? write.body.paymentIntentId.trim()
        : "";
    if (!paymentIntentId || paymentIntentId.length > 255) {
      return jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    const copy = await readInvoiceCopy(paymentIntentId);
    if (!copy.ok) return jsonErrorNoStore(copy.error, { status: REFUSALS[copy.error] });

    return new Response(new Uint8Array(copy.content), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${copy.filename}"`,
        "Content-Type": "application/pdf",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logSafeError("Failed to build a purchase invoice for the admin", error);
    return jsonErrorNoStore("invoice_failed", { status: 500 });
  }
}
