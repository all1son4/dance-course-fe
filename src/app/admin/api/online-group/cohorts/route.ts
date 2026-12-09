import { readAdminWrite, refuseAdminRead } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import {
  closeCohortFromAdmin,
  getCohortsOverview,
  setCohortDurationWeeks,
  setCohortPreviousChatRemoval,
} from "@/lib/online-group/cohort-admin";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

// The post text is the largest field: a few hundred characters of Telegram text.
const MAX_BODY_BYTES = 16 * 1024;
const MAX_POST_LENGTH = 4096;

type CloseCohortBody = {
  cohortId?: unknown;
  confirmationTitle?: unknown;
  lessonsCleared?: unknown;
  openNextCohortSales?: unknown;
  post?: { pin?: unknown; text?: unknown } | null;
};

// Rule refusals of the closure service the window explains to the admin.
const CLIENT_ERRORS = new Set([
  "cohort_closure_before_start",
  "cohort_closure_lessons_not_cleared",
  "cohort_closure_next_cohort_missing",
  "cohort_closure_not_found",
  "cohort_closure_title_mismatch",
]);

export async function GET(request: Request) {
  const refused = await refuseAdminRead(request);
  if (refused) return refused;

  try {
    return jsonNoStore({ cohorts: await getCohortsOverview() });
  } catch (error) {
    logSafeError("Failed to load Online Group cohorts", error);
    return jsonErrorNoStore("cohorts_unavailable", { status: 500 });
  }
}

/** The "Закрыть поток" window (section 6.2, HUB-D19, D20, D27, D29). */
export async function POST(request: Request) {
  const write = await readAdminWrite<CloseCohortBody>(request, {
    keyPrefix: "admin:online-group-cohort-close",
    limit: 5,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    const cohortId = typeof body?.cohortId === "string" ? body.cohortId.trim() : "";
    const confirmationTitle =
      typeof body?.confirmationTitle === "string" ? body.confirmationTitle : "";
    const postText = typeof body?.post?.text === "string" ? body.post.text.trim() : "";

    if (
      !cohortId ||
      typeof body?.lessonsCleared !== "boolean" ||
      typeof body?.openNextCohortSales !== "boolean" ||
      postText.length > MAX_POST_LENGTH
    ) {
      return jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    const result = await closeCohortFromAdmin({
      cohortId,
      confirmationTitle,
      lessonsCleared: body.lessonsCleared,
      openNextCohortSales: body.openNextCohortSales,
      post: postText ? { pin: body.post?.pin === true, text: postText } : null,
    });

    return jsonNoStore({ result, status: "closed" });
  } catch (error) {
    const errorCode = error instanceof Error ? error.message : "";
    if (CLIENT_ERRORS.has(errorCode)) {
      return jsonErrorNoStore(errorCode, { status: 409 });
    }
    logSafeError("Failed to close an Online Group cohort", error);
    return jsonErrorNoStore("cohort_close_failed", { status: 500 });
  }
}

/** HUB-D44: turns the removal from the previous cohort's chat on or off. */
export async function PATCH(request: Request) {
  const write = await readAdminWrite<{
    cohortId?: unknown;
    durationWeeks?: unknown;
    removesPreviousChatMembers?: unknown;
  }>(request, {
    keyPrefix: "admin:online-group-cohort-switch",
    limit: 20,
    maxBodyBytes: 1024,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    const cohortId = typeof body?.cohortId === "string" ? body.cohortId.trim() : "";
    if (!cohortId) return jsonErrorNoStore("invalid_request_body", { status: 400 });

    // One setting per request: the cohort length (HUB-D50) or the HUB-D44 switch.
    if (typeof body?.durationWeeks === "number") {
      return jsonNoStore(
        await setCohortDurationWeeks({ cohortId, durationWeeks: body.durationWeeks }),
      );
    }
    if (typeof body?.removesPreviousChatMembers !== "boolean") {
      return jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    return jsonNoStore(
      await setCohortPreviousChatRemoval({
        cohortId,
        enabled: body.removesPreviousChatMembers,
      }),
    );
  } catch (error) {
    const errorCode = error instanceof Error ? error.message : "";
    if (
      errorCode === "cohort_not_found" ||
      errorCode === "cohort_has_no_previous" ||
      errorCode === "cohort_duration_invalid"
    ) {
      return jsonErrorNoStore(errorCode, { status: 409 });
    }
    logSafeError("Failed to switch the previous chat removal", error);
    return jsonErrorNoStore("cohort_update_failed", { status: 500 });
  }
}
