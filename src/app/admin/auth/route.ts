import {
  ADMIN_SESSION_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionCookieValue,
  isAdminPasswordConfigured,
  isAdminPasswordValid,
  isAdminRequestAuthenticated,
} from "@/lib/admin/session";
import {
  getBrowserJsonRequestErrorResponse,
  isTrustedBrowserOrigin,
  jsonErrorNoStore,
  jsonNoStore,
  parseJsonBody,
  rateLimitErrorResponse,
} from "@/lib/http-security";
import { consumeRequestRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MAX_AUTH_BODY_BYTES = 2 * 1024;

type AuthBody = {
  password?: string;
};

export async function GET(request: Request) {
  if (!isAdminPasswordConfigured()) {
    return jsonErrorNoStore("auth_not_configured", { status: 503 });
  }

  return jsonNoStore({
    authorized: isAdminRequestAuthenticated(request),
  });
}

export async function POST(request: Request) {
  // Origin is answered before the configuration probe so an untrusted caller
  // cannot learn whether an admin password is set on this deployment. The
  // shared guard then re-checks it and applies the body-shape rules.
  if (!isTrustedBrowserOrigin(request)) {
    return jsonErrorNoStore("invalid_origin", { status: 403 });
  }

  if (!isAdminPasswordConfigured()) {
    return jsonErrorNoStore("auth_not_configured", { status: 503 });
  }

  const requestErrorResponse = getBrowserJsonRequestErrorResponse(
    request,
    MAX_AUTH_BODY_BYTES,
  );

  if (requestErrorResponse) {
    return requestErrorResponse;
  }

  const rateLimit = await consumeRequestRateLimit({
    keyPrefix: "admin:invite-links:auth",
    limit: 20,
    onBackendUnavailable: "deny",
    request,
    windowMs: 60_000,
  });

  const rateLimitError = rateLimitErrorResponse(rateLimit);
  if (rateLimitError) return rateLimitError;

  const { body, errorResponse: bodyErrorResponse } = await parseJsonBody<AuthBody>(
    request,
    MAX_AUTH_BODY_BYTES,
  );

  if (bodyErrorResponse) {
    return bodyErrorResponse;
  }

  if (!body) {
    return jsonErrorNoStore("invalid_request_body", { status: 400 });
  }

  const password = body.password?.trim() ?? "";

  if (!isAdminPasswordValid(password)) {
    return jsonErrorNoStore("invalid_password", { status: 401 });
  }

  const sessionCookieValue = createAdminSessionCookieValue();

  if (!sessionCookieValue) {
    return jsonErrorNoStore("auth_not_configured", { status: 503 });
  }

  const response = jsonNoStore({
    authorized: true,
    status: "ok",
  });

  response.cookies.set({
    name: ADMIN_SESSION_COOKIE_NAME,
    value: sessionCookieValue,
    httpOnly: true,
    maxAge: ADMIN_SESSION_TTL_SECONDS,
    path: "/admin",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}

export async function DELETE(request: Request) {
  if (!isTrustedBrowserOrigin(request)) {
    return jsonErrorNoStore("invalid_origin", { status: 403 });
  }

  const response = jsonNoStore({
    status: "ok",
  });

  response.cookies.set({
    name: ADMIN_SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    maxAge: 0,
    path: "/admin",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
