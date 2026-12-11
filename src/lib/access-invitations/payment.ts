/*
 * How an admin invitation is paid for (owner, 2026-11-29): a gift, money still
 * awaited, or paid past the site. Anna's own count: the sales, the report and the
 * invoices read Stripe only and never look at it.
 */
export const INVITATION_PAYMENTS = ["gift", "awaiting", "paid_offsite"] as const;
export type InvitationPayment = (typeof INVITATION_PAYMENTS)[number];

export const isInvitationPayment = (value: unknown): value is InvitationPayment =>
  INVITATION_PAYMENTS.includes(value as InvitationPayment);
