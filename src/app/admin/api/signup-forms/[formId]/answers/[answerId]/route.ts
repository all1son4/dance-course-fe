import { changeSignupAnswer, deleteSignupAnswer } from "@/db/signup-forms-admin";
import { parseSignupAnswerPatch } from "@/lib/signup-forms/admin-input";

import {
  allUuids,
  checkAdminDelete,
  failureResponse,
  invalidInputResponse,
  notFoundResponse,
  readAdminWrite,
  resultResponse,
} from "../../../route-guard";

export const runtime = "nodejs";

type Context = { params: Promise<{ answerId: string; formId: string }> };

/** One tick in the row: «оплачено» by hand, one of the marks, or the note. */
export async function PATCH(request: Request, { params }: Context) {
  const write = await readAdminWrite(request);
  if (write.response) return write.response;
  const { answerId, formId } = await params;
  if (!allUuids(formId, answerId)) return notFoundResponse();
  const patch = parseSignupAnswerPatch(write.body);
  if (!patch.ok) return invalidInputResponse(patch.error);
  try {
    return resultResponse(await changeSignupAnswer(formId, answerId, patch.value));
  } catch (error) {
    return failureResponse("Failed to change a sign-up answer", error);
  }
}

/** Removes the row with its answers and ticks. */
export async function DELETE(request: Request, { params }: Context) {
  const refused = await checkAdminDelete(request);
  if (refused) return refused;
  const { answerId, formId } = await params;
  if (!allUuids(formId, answerId)) return notFoundResponse();
  try {
    return resultResponse(await deleteSignupAnswer(formId, answerId));
  } catch (error) {
    return failureResponse("Failed to delete a sign-up answer", error);
  }
}
