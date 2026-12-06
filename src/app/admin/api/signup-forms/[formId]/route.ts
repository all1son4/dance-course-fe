import {
  closeSignupForm,
  deleteSignupForm,
  openSignupForm,
  readSignupBindingOptions,
  readSignupFormForAdmin,
  saveSignupForm,
  startNextSignupRound,
} from "@/db/signup-forms-admin";
import { isAdminInviteLinksRequestAuthenticated } from "@/lib/admin-invite-links-auth";
import { jsonNoStore } from "@/lib/http-security";
import {
  parseSignupFormSettings,
  parseSignupRoundLabel,
  parseSignupSeatLimit,
} from "@/lib/signup-forms/admin-input";

import {
  allUuids,
  checkAdminDelete,
  failureResponse,
  invalidInputResponse,
  notFoundResponse,
  readAdminWrite,
  resultResponse,
  signupPreviewPath,
  unauthorizedResponse,
} from "../route-guard";

export const runtime = "nodejs";

type Context = { params: Promise<{ formId: string }> };

/**
 * One form for the editor, with a preview link that opens it on the site even
 * as a draft or while closed (valid for two hours).
 */
export async function GET(request: Request, { params }: Context) {
  if (!isAdminInviteLinksRequestAuthenticated(request)) return unauthorizedResponse();
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  try {
    const [form, bindings] = await Promise.all([
      readSignupFormForAdmin(formId),
      readSignupBindingOptions(),
    ]);
    if (!form) return notFoundResponse();
    return jsonNoStore({ bindings, form, previewPath: signupPreviewPath(form.slug) });
  } catch (error) {
    return failureResponse("Failed to read a sign-up form", error);
  }
}

/** The editor's «Сохранить». */
export async function PATCH(request: Request, { params }: Context) {
  const write = await readAdminWrite(request);
  if (write.response) return write.response;
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  const input = parseSignupFormSettings(write.body);
  if (!input.ok) return invalidInputResponse(input.error);
  try {
    return resultResponse(await saveSignupForm(formId, input.value));
  } catch (error) {
    return failureResponse("Failed to save a sign-up form", error);
  }
}

/**
 * The round's state: `open` (with `seatLimit` it is «Поднять и открыть»),
 * `close`, or `next-round` with the new round's `label`.
 */
export async function POST(request: Request, { params }: Context) {
  const write = await readAdminWrite(request);
  if (write.response) return write.response;
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  const body = write.body as { action?: unknown; label?: unknown; seatLimit?: unknown };
  try {
    if (body.action === "open") {
      let raiseSeatLimitTo: number | null = null;
      if (body.seatLimit !== undefined) {
        const seatLimit = parseSignupSeatLimit(body.seatLimit);
        if (!seatLimit.ok) return invalidInputResponse(seatLimit.error);
        raiseSeatLimitTo = seatLimit.value;
      }
      return resultResponse(await openSignupForm(formId, { raiseSeatLimitTo }));
    }
    if (body.action === "close") return resultResponse(await closeSignupForm(formId));
    if (body.action === "next-round") {
      const label = parseSignupRoundLabel(body.label);
      if (!label.ok) return invalidInputResponse(label.error);
      return resultResponse(await startNextSignupRound(formId, label.value));
    }
    return invalidInputResponse("invalid_request_body");
  } catch (error) {
    return failureResponse("Failed to change a sign-up round", error);
  }
}

/** Only a form nobody has answered. */
export async function DELETE(request: Request, { params }: Context) {
  const refused = await checkAdminDelete(request);
  if (refused) return refused;
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  try {
    return resultResponse(await deleteSignupForm(formId));
  } catch (error) {
    return failureResponse("Failed to delete a sign-up form", error);
  }
}
