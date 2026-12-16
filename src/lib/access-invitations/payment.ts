/*
 * How an admin invitation is paid for: a gift, money still
 * awaited, or paid past the site — the admin's own count, never the reports. The
 * fourth
 * state, paid on the site, is set only by a payment through the
 * invitation's pay link; that payment is a sale of its own and the reports read it.
 */
export const INVITATION_PAYMENTS = ["gift", "awaiting", "paid_offsite"] as const;
/** What the admin marks by hand. */
export type InvitationPayment = (typeof INVITATION_PAYMENTS)[number];
/** What an invitation may say: the admin's mark, or paid through its pay link. */
export type InvitationPaymentState = InvitationPayment | "paid_site";

export const isInvitationPayment = (value: unknown): value is InvitationPayment =>
  INVITATION_PAYMENTS.includes(value as InvitationPayment);

/** Paid either way: on the site through its pay link, or past it by the admin's mark. */
export const isPaidInvitation = (payment: InvitationPaymentState | null | undefined) =>
  payment === "paid_site" || payment === "paid_offsite";
