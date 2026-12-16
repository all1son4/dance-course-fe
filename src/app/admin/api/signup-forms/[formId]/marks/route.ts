import { addSignupMark } from "@/db/signup-forms-admin";
import { parseSignupMarkLabel } from "@/lib/signup-forms/admin-input";

import {
  allUuids,
  failureResponse,
  invalidInputResponse,
  notFoundResponse,
  readFormWrite,
  resultResponse,
} from "../../route-guard";

export const runtime = "nodejs";

/** «+ Отметка»: the admin's own word for a column of ticks in the answers table. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ formId: string }> },
) {
  const write = await readFormWrite(request);
  if (write.response) return write.response;
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  const label = parseSignupMarkLabel((write.body as { label?: unknown }).label);
  if (!label.ok) return invalidInputResponse(label.error);
  try {
    return resultResponse(await addSignupMark(formId, label.value), ({ markId }) => ({
      markId,
    }));
  } catch (error) {
    return failureResponse("Failed to add a sign-up mark", error);
  }
}
