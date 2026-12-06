import { revalidateTag } from "next/cache";

import type { SignupAdminResult } from "@/db/signup-forms-admin";
import { isAdminInviteLinksRequestAuthenticated } from "@/lib/admin-invite-links-auth";
import {
  getBrowserJsonRequestErrorResponse,
  isTrustedBrowserOrigin,
  jsonErrorNoStore,
  jsonNoStore,
  parseJsonBody,
  rateLimitErrorResponse,
} from "@/lib/http-security";
import { consumeRequestRateLimit } from "@/lib/rate-limit";
import { logSafeError } from "@/lib/safe-error-log";
import { isUuid } from "@/lib/signup-forms/admin-input";
import { createSignupPreviewToken } from "@/lib/signup-forms/preview-token";
import { SIGNUP_FORMS_CACHE_TAG } from "@/lib/signup-forms/public-links";

/*
 * The one gate every sign-up form admin route goes through: the admin session,
 * a same-site browser request, a generous rate limit (Anna ticks a table of rows
 * quickly), a bounded JSON body; and one way to answer a refusal from the data
 * layer. Not a route itself: only `route.ts` files are.
 */

const MAX_BODY_BYTES = 64 * 1024;

const STATUS_BY_ERROR: Record<string, number> = {
  invalid_request_body: 400,
  not_found: 404,
};

export const unauthorizedResponse = () =>
  jsonErrorNoStore("unauthorized", { status: 401 });

export const notFoundResponse = () => jsonErrorNoStore("not_found", { status: 404 });

/** A route's ids are uuids; anything else is a form that does not exist. */
export const allUuids = (...ids: string[]) => ids.every(isUuid);

const consumeLimit = async (request: Request) =>
  rateLimitErrorResponse(
    await consumeRequestRateLimit({
      keyPrefix: "admin:signup-forms",
      limit: 240,
      onBackendUnavailable: "deny",
      request,
      windowMs: 60_000,
    }),
  );

export type AdminWrite =
  { body: unknown; response?: never } | { body?: never; response: Response };

/** For POST and PATCH: the parsed body, or the response that refuses the request. */
export const readAdminWrite = async (request: Request): Promise<AdminWrite> => {
  if (!isAdminInviteLinksRequestAuthenticated(request)) {
    return { response: unauthorizedResponse() };
  }
  const requestError = getBrowserJsonRequestErrorResponse(request, MAX_BODY_BYTES);
  if (requestError) return { response: requestError };
  const limited = await consumeLimit(request);
  if (limited) return { response: limited };
  const { body, errorResponse } = await parseJsonBody<unknown>(request, MAX_BODY_BYTES);
  if (errorResponse) return { response: errorResponse };
  if (body === null || typeof body !== "object") {
    return { response: jsonErrorNoStore("invalid_request_body", { status: 400 }) };
  }
  return { body };
};

/** For DELETE: no body, but the same session, origin and limit. */
export const checkAdminDelete = async (request: Request): Promise<Response | null> => {
  if (!isAdminInviteLinksRequestAuthenticated(request)) return unauthorizedResponse();
  if (!isTrustedBrowserOrigin(request)) {
    return jsonErrorNoStore("invalid_origin", { status: 403 });
  }
  return consumeLimit(request);
};

/** A field the admin sent that does not pass the rules. */
export const invalidInputResponse = (error: string) =>
  jsonErrorNoStore(error, { status: STATUS_BY_ERROR[error] ?? 422 });

/**
 * A change's answer. Every change can move a card's button on the site (a round
 * opened, a seat paid by hand, an address), so a success also expires the cards'
 * shared copy of the forms now, not 30 seconds later. A refusal from the data
 * layer is 404 for a missing row and 409 for everything else.
 */
export const resultResponse = <T>(
  result: SignupAdminResult<T>,
  okBody: (value: T) => unknown = () => ({ ok: true }),
) => {
  if (result.ok) {
    revalidateTag(SIGNUP_FORMS_CACHE_TAG, { expire: 0 });
    return jsonNoStore(okBody(result as T));
  }
  return jsonNoStore(
    { errorCode: result.error, ...(result.details ? { details: result.details } : {}) },
    { status: STATUS_BY_ERROR[result.error] ?? 409 },
  );
};

/** Unexpected failures are logged without personal data and answered plainly. */
export const failureResponse = (message: string, error: unknown) => {
  logSafeError(message, error);
  return jsonErrorNoStore("signup_forms_unavailable", { status: 500 });
};

/** The form on the site even as a draft or while closed, for two hours. */
export const signupPreviewPath = (slug: string) => {
  const token = createSignupPreviewToken(slug);
  return `/signup/${slug}${token ? `?preview=${encodeURIComponent(token)}` : ""}`;
};
