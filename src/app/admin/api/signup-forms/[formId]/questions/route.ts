import { addSignupQuestion } from "@/db/signup-forms-admin";
import { parseSignupQuestionDraft } from "@/lib/signup-forms/admin-input";

import {
  allUuids,
  failureResponse,
  invalidInputResponse,
  notFoundResponse,
  readAdminWrite,
  resultResponse,
} from "../../route-guard";

export const runtime = "nodejs";

/** «Добавить вопрос»: only while the round is closed. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ formId: string }> },
) {
  const write = await readAdminWrite(request);
  if (write.response) return write.response;
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  const draft = parseSignupQuestionDraft(write.body);
  if (!draft.ok) return invalidInputResponse(draft.error);
  try {
    return resultResponse(
      await addSignupQuestion(formId, draft.value),
      ({ questionId }) => ({
        questionId,
      }),
    );
  } catch (error) {
    return failureResponse("Failed to add a sign-up question", error);
  }
}
