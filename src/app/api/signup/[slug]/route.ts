import { readSignupFormPage, submitSignupAnswer } from "@/db/signup-forms";
import { CHECKOUT_PRIVACY_POLICY_VERSION } from "@/lib/checkout-consent";
import {
  getBrowserJsonRequestErrorResponse,
  jsonErrorNoStore,
  jsonNoStore,
  jsonRateLimited,
  parseJsonBody,
} from "@/lib/http-security";
import { consumeRequestRateLimit } from "@/lib/rate-limit";
import { logSafeError } from "@/lib/safe-error-log";
import { isUuid } from "@/lib/signup-forms/admin-input";
import { buildSignupFormRules, getSignupTariffs } from "@/lib/signup-forms/form-rules";
import { resolveSignupLocale } from "@/lib/signup-forms/form-state";
import {
  type SignupAnswerInput,
  validateSignupAnswer,
} from "@/lib/signup-forms/submission";

export const runtime = "nodejs";

const MAX_SIGNUP_BODY_BYTES = 32 * 1024;

type SignupRequestBody = SignupAnswerInput & {
  consentAccepted?: unknown;
  locale?: unknown;
  submissionKey?: unknown;
  /** The hidden trap field: people never see it, bots fill every input. */
  website?: unknown;
};

/**
 * One answer to a sign-up form. Replies: 200 `accepted` or `duplicate` (the same
 * email or Instagram already answered this round), 409 `closed` or `full` (every
 * seat is paid for), 404 for an
 * unknown or unpublished form, 422 with field error codes.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const requestError = getBrowserJsonRequestErrorResponse(request, MAX_SIGNUP_BODY_BYTES);
  if (requestError) return requestError;

  // A whole class may sign up from the studio's Wi-Fi, behind one address.
  const rateLimit = await consumeRequestRateLimit({
    keyPrefix: "signup-form",
    limit: 40,
    request,
    windowMs: 10 * 60_000,
  });
  if (rateLimit.limited) return jsonRateLimited(rateLimit.retryAfterSeconds);

  const { body, errorResponse } = await parseJsonBody<SignupRequestBody>(
    request,
    MAX_SIGNUP_BODY_BYTES,
  );
  if (errorResponse) return errorResponse;
  if (!body) return jsonErrorNoStore("invalid_request_body", { status: 400 });

  // A filled trap looks accepted to the bot and is never stored. It leaves a
  // line in «Система», so a real person caught by it would not go unseen.
  if (typeof body.website === "string" && body.website.trim()) {
    logSafeError(
      "A sign-up form's bot trap was filled",
      new Error("signup_trap_filled"),
      {
        severity: "warning",
      },
    );
    return jsonNoStore({ status: "accepted" });
  }

  const submissionKey = typeof body.submissionKey === "string" ? body.submissionKey : "";
  if (!isUuid(submissionKey)) {
    return jsonErrorNoStore("invalid_submission_key", { status: 400 });
  }

  const { slug } = await params;
  const locale = resolveSignupLocale(typeof body.locale === "string" ? body.locale : "");

  try {
    const page = await readSignupFormPage(slug);
    if (!page || page.state === "draft") {
      return jsonErrorNoStore("not_found", { status: 404 });
    }
    // «Closed» is decided by submitSignupAnswer under the round's lock, after it
    // looks for this submission: a retry whose first answer was stored just before
    // the round closed still gets «accepted».
    if (!page.round) {
      return jsonNoStore({ status: "closed" }, { status: 409 });
    }

    const validation = validateSignupAnswer(body, buildSignupFormRules(page, locale));
    const errors = validation.ok ? {} : { ...validation.errors };
    if (body.consentAccepted !== true) errors.consent = "required";
    if (!validation.ok || Object.keys(errors).length > 0) {
      return jsonNoStore({ errors, status: "invalid" }, { status: 422 });
    }

    const offer = getSignupTariffs(page).find(
      (candidate) => candidate.externalOfferId === validation.value.offerId,
    );
    const result = await submitSignupAnswer({
      answer: validation.value,
      formId: page.form.id,
      locale,
      offerId: offer?.id ?? null,
      privacyPolicyVersion: CHECKOUT_PRIVACY_POLICY_VERSION,
      roundId: page.round.id,
      submissionKey,
    });

    if (result.status === "not_found") {
      return jsonErrorNoStore("not_found", { status: 404 });
    }
    if (result.status === "closed" || result.status === "full") {
      return jsonNoStore({ status: result.status }, { status: 409 });
    }
    return jsonNoStore({ status: result.status });
  } catch (error) {
    logSafeError("Failed to store a sign-up form answer", error);
    return jsonErrorNoStore("signup_failed", { status: 500 });
  }
}
