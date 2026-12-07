import { editSignupQuestion, removeSignupQuestion } from "@/db/signup-forms-admin";
import { parseSignupQuestionDraft } from "@/lib/signup-forms/admin-input";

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

type Context = { params: Promise<{ formId: string; questionId: string }> };

/** Saves the dialog; an answered question comes back with a new id. */
export async function PATCH(request: Request, { params }: Context) {
  const write = await readAdminWrite(request);
  if (write.response) return write.response;
  const { formId, questionId } = await params;
  if (!allUuids(formId, questionId)) return notFoundResponse();
  const draft = parseSignupQuestionDraft(write.body);
  if (!draft.ok) return invalidInputResponse(draft.error);
  try {
    return resultResponse(
      await editSignupQuestion(formId, questionId, draft.value),
      ({ questionId: id }) => ({ questionId: id }),
    );
  } catch (error) {
    return failureResponse("Failed to edit a sign-up question", error);
  }
}

/** «Удалить вопрос»: an answered one is only retired, its answers stay readable. */
export async function DELETE(request: Request, { params }: Context) {
  const refused = await checkAdminDelete(request);
  if (refused) return refused;
  const { formId, questionId } = await params;
  if (!allUuids(formId, questionId)) return notFoundResponse();
  try {
    return resultResponse(await removeSignupQuestion(formId, questionId));
  } catch (error) {
    return failureResponse("Failed to remove a sign-up question", error);
  }
}
