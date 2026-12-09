import {
  createSignupForm,
  listSignupFormsForAdmin,
  readSignupBindingOptions,
} from "@/db/signup-forms-admin";
import { refuseAdminRead } from "@/lib/admin/route-guard";
import { jsonNoStore } from "@/lib/http-security";
import { parseSignupFormCreate } from "@/lib/signup-forms/admin-input";

import {
  failureResponse,
  invalidInputResponse,
  readFormWrite,
  resultResponse,
} from "./route-guard";

export const runtime = "nodejs";

/** «Формы записи»: every form with its current round, and what a form can be bound to. */
export async function GET(request: Request) {
  const refused = await refuseAdminRead(request);
  if (refused) return refused;
  try {
    const [forms, bindings] = await Promise.all([
      listSignupFormsForAdmin(),
      readSignupBindingOptions(),
    ]);
    return jsonNoStore({ bindings, forms });
  } catch (error) {
    return failureResponse("Failed to list sign-up forms", error);
  }
}

/** «Новая форма»: a draft with its first round, closed. */
export async function POST(request: Request) {
  const write = await readFormWrite(request);
  if (write.response) return write.response;
  const input = parseSignupFormCreate(write.body);
  if (!input.ok) return invalidInputResponse(input.error);
  try {
    return resultResponse(await createSignupForm(input.value), ({ formId }) => ({
      formId,
    }));
  } catch (error) {
    return failureResponse("Failed to create a sign-up form", error);
  }
}
