import { readSignupFormHead } from "@/db/signup-forms-admin";
import { isAdminInviteLinksRequestAuthenticated } from "@/lib/admin-invite-links-auth";

import {
  allUuids,
  failureResponse,
  notFoundResponse,
  signupPreviewPath,
} from "../../route-guard";

export const runtime = "nodejs";

type Context = { params: Promise<{ formId: string }> };

const redirectTo = (path: string, request: Request) =>
  new Response(null, {
    headers: {
      "Cache-Control": "no-store",
      Location: new URL(path, request.url).toString(),
    },
    status: 303,
  });

/**
 * «Предпросмотр»: a fresh two-hour link at the moment Anna clicks, so an admin
 * tab left open since the morning never opens an expired one. A signed-out tab
 * goes to the admin's sign-in.
 */
export async function GET(request: Request, { params }: Context) {
  if (!isAdminInviteLinksRequestAuthenticated(request)) {
    return redirectTo("/admin", request);
  }
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  try {
    const form = await readSignupFormHead(formId);
    if (!form) return notFoundResponse();
    return redirectTo(signupPreviewPath(form.slug), request);
  } catch (error) {
    return failureResponse("Failed to open a sign-up form preview", error);
  }
}
