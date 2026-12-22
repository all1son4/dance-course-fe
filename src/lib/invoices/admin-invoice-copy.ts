import type Stripe from "stripe";

import { findVerifiedSucceededStripeEvent } from "@/db/admin-operations";
import { findPaymentRecordByIntentIdFromDatabase } from "@/db/payment-records";
import { ERASED_PERSON_NAME } from "@/lib/admin/person-key";
import { shouldShowOfferToBuyer } from "@/lib/sellable-products-localization";

import { buildPurchaseInvoiceAttachment } from "./purchase-invoice";

export type InvoiceCopy =
  | { ok: true; content: Buffer; filename: string }
  | {
      ok: false;
      error: "invoice_buyer_erased" | "invoice_missing" | "purchase_not_found";
    };

/**
 * The invoice a buyer received, built again for the admin: the same number, issue day,
 * buyer and amount, by the same renderer, so it is the document that went out. Nothing
 * is stored. A purchase without an invoice, or whose buyer was erased, has none.
 */
export const readInvoiceCopy = async (paymentIntentId: string): Promise<InvoiceCopy> => {
  const paymentRecord = await findPaymentRecordByIntentIdFromDatabase(paymentIntentId);
  if (!paymentRecord) return { error: "purchase_not_found", ok: false };
  if (!paymentRecord.invoice_number || !paymentRecord.invoice_issued_at) {
    return { error: "invoice_missing", ok: false };
  }
  if (paymentRecord.customer_full_name.trim() === ERASED_PERSON_NAME) {
    return { error: "invoice_buyer_erased", ok: false };
  }

  // The email named the tariff as the payment chose; the stored event keeps that
  // choice, and without it the catalogue rule decides, as it did for the email.
  const event = await findVerifiedSucceededStripeEvent(paymentIntentId);
  const metadata = (event?.data.object as Stripe.PaymentIntent | undefined)?.metadata;
  const invoice = await buildPurchaseInvoiceAttachment({
    issuedAt: new Date(paymentRecord.invoice_issued_at),
    paymentRecord,
    showOfferLabel: shouldShowOfferToBuyer(metadata, paymentRecord.offer_id),
  });
  return {
    content: Buffer.from(invoice.content, "base64"),
    filename: invoice.filename,
    ok: true,
  };
};
