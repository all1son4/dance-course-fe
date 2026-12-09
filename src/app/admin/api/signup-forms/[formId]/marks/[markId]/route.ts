import { removeSignupMark } from "@/db/signup-forms-admin";

import {
  allUuids,
  failureResponse,
  notFoundResponse,
  refuseFormDelete,
  resultResponse,
} from "../../../route-guard";

export const runtime = "nodejs";

/** Removes a mark and its ticks; «Оплачено» is not a mark and cannot be removed. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ formId: string; markId: string }> },
) {
  const refused = await refuseFormDelete(request);
  if (refused) return refused;
  const { formId, markId } = await params;
  if (!allUuids(formId, markId)) return notFoundResponse();
  try {
    return resultResponse(await removeSignupMark(formId, markId));
  } catch (error) {
    return failureResponse("Failed to remove a sign-up mark", error);
  }
}
