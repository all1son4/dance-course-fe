import {
  getBrowserJsonRequestErrorResponse,
  isTrustedBrowserOrigin,
  jsonErrorNoStore,
  parseJsonBody,
  rateLimitErrorResponse,
} from "@/lib/http-security";
import { consumeRequestRateLimit } from "@/lib/rate-limit";

import { isAdminRequestAuthenticated } from "./session";

/*
 * The one gate every admin route goes through, in one order: the admin session,
 * then for a change a same-site browser request, then the route's own rate
 * limit, then a bounded JSON body. Each route keeps its own limit and body size;
 * only the order and the answers to a refusal are shared.
 */

type AdminRateLimit = {
  keyPrefix: string;
  limit: number;
};

const WINDOW_MS = 60_000;

export const unauthorizedResponse = () =>
  jsonErrorNoStore("unauthorized", { status: 401 });

/** A change may not run without the limiter; a read falls back to the instance's own. */
const consumeAdminLimit = async (
  request: Request,
  { keyPrefix, limit }: AdminRateLimit,
  onBackendUnavailable: "deny" | "local",
) =>
  rateLimitErrorResponse(
    await consumeRequestRateLimit({
      keyPrefix,
      limit,
      onBackendUnavailable,
      request,
      windowMs: WINDOW_MS,
    }),
  );

/** For GET: the admin session and, for the heavier reads, a limit. */
export const refuseAdminRead = async (
  request: Request,
  rateLimit?: AdminRateLimit,
): Promise<Response | null> => {
  if (!isAdminRequestAuthenticated(request)) return unauthorizedResponse();

  return rateLimit ? consumeAdminLimit(request, rateLimit, "local") : null;
};

/** For a change without a body (a bare POST, DELETE): session, origin, limit. */
export const refuseAdminAction = async (
  request: Request,
  rateLimit: AdminRateLimit,
): Promise<Response | null> => {
  if (!isAdminRequestAuthenticated(request)) return unauthorizedResponse();
  if (!isTrustedBrowserOrigin(request)) {
    return jsonErrorNoStore("invalid_origin", { status: 403 });
  }

  return consumeAdminLimit(request, rateLimit, "deny");
};

export type AdminWrite<Body> =
  { body: Body; response?: never } | { body?: never; response: Response };

/** For POST and PATCH with a JSON object body: the parsed body, or the refusal. */
export const readAdminWrite = async <Body extends object = Record<string, unknown>>(
  request: Request,
  { maxBodyBytes, ...rateLimit }: AdminRateLimit & { maxBodyBytes: number },
): Promise<AdminWrite<Body>> => {
  if (!isAdminRequestAuthenticated(request)) return { response: unauthorizedResponse() };

  const requestError = getBrowserJsonRequestErrorResponse(request, maxBodyBytes);
  if (requestError) return { response: requestError };

  const limited = await consumeAdminLimit(request, rateLimit, "deny");
  if (limited) return { response: limited };

  const { body, errorResponse } = await parseJsonBody<Body>(request, maxBodyBytes);
  if (errorResponse) return { response: errorResponse };
  if (body === null || typeof body !== "object") {
    return { response: jsonErrorNoStore("invalid_request_body", { status: 400 }) };
  }

  return { body };
};
