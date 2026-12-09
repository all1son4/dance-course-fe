import {
  createEmailCampaignLead,
  FIRST_TOUCH_SALES_START_CAMPAIGN_KEY,
  isValidEmailCampaignEmail,
  normalizeEmailCampaignEmail,
} from "@/lib/email-campaigns";
import {
  getBrowserJsonRequestErrorResponse,
  jsonErrorNoStore,
  jsonNoStore,
  jsonRateLimited,
  parseJsonBody,
} from "@/lib/http-security";
import { consumeRequestRateLimit } from "@/lib/rate-limit";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

const MAX_COURSE_SIGNUP_BODY_BYTES = 8 * 1024;
const MAX_FIELD_LENGTH = 500;

type CourseSignupBody = {
  consentAccepted?: boolean;
  email?: string;
  fullName?: string;
  locale?: string;
  socialContact?: string;
  /** The bot trap: a person never sees it, so it arrives empty. */
  website?: string;
};

const normalizeText = (value: unknown, maxLength = MAX_FIELD_LENGTH) =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

export async function POST(request: Request) {
  const requestErrorResponse = getBrowserJsonRequestErrorResponse(
    request,
    MAX_COURSE_SIGNUP_BODY_BYTES,
  );

  if (requestErrorResponse) {
    return requestErrorResponse;
  }

  const rateLimit = await consumeRequestRateLimit({
    keyPrefix: "course-signup",
    limit: 30,
    request,
    windowMs: 60_000,
  });

  if (rateLimit.limited) {
    return jsonRateLimited(rateLimit.retryAfterSeconds);
  }

  const { body, errorResponse: bodyErrorResponse } =
    await parseJsonBody<CourseSignupBody>(request, MAX_COURSE_SIGNUP_BODY_BYTES);

  if (bodyErrorResponse) {
    return bodyErrorResponse;
  }

  if (!body) {
    return jsonErrorNoStore("invalid_request_body", { status: 400 });
  }

  // A filled trap looks registered to the bot and is never stored; the warning in
  // «Система» keeps a real person caught by it from going unseen.
  if (typeof body.website === "string" && body.website.trim()) {
    logSafeError(
      "The First Touch waitlist's bot trap was filled",
      new Error("course_signup_trap_filled"),
      { severity: "warning" },
    );
    return jsonNoStore({ status: "registered" });
  }

  const fullName = normalizeText(body.fullName, 120);
  const socialContact = normalizeText(body.socialContact, 160);
  const email = normalizeEmailCampaignEmail(normalizeText(body.email, 254));
  const locale = normalizeText(body.locale, 20);

  if (!fullName || !socialContact || !email) {
    return jsonErrorNoStore("missing_required_fields", { status: 400 });
  }

  if (!isValidEmailCampaignEmail(email)) {
    return jsonErrorNoStore("invalid_email", { status: 400 });
  }

  if (body.consentAccepted !== true) {
    return jsonErrorNoStore("missing_consent", { status: 400 });
  }

  try {
    // An address already on the list gets the same answer as a new one, so the
    // form cannot tell anybody whether someone else signed up; one email still
    // reaches the address when sales open.
    await createEmailCampaignLead({
      campaignKey: FIRST_TOUCH_SALES_START_CAMPAIGN_KEY,
      email,
      fullName,
      locale,
      socialContact,
    });

    return jsonNoStore({
      status: "registered",
    });
  } catch (error) {
    logSafeError("Failed to store course signup lead", error);

    return jsonErrorNoStore("course_signup_failed", { status: 500 });
  }
}
