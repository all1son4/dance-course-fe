import { isUuid } from "@/lib/uuid";

/** The PaymentIntent metadata key that names the invitation a payment pays for. */
export const SETTLES_INVITATION_METADATA_KEY = "settles_invitation_id";

/** The invitation a payment pays for, from its metadata; null for every other payment. */
export const readSettledInvitationId = (
  metadata: Record<string, string> | null | undefined,
): string | null => {
  const id = metadata?.[SETTLES_INVITATION_METADATA_KEY]?.trim().toLowerCase() ?? "";
  return isUuid(id) ? id : null;
};
