import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { retryCohortClosurePost } from "@/lib/online-group/cohort-admin";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 2 * 1024;

/** "Повторить" for a closure post the bot could not publish (HUB-D29). */
export async function POST(request: Request) {
  const write = await readAdminWrite<{ cohortId?: unknown }>(request, {
    keyPrefix: "admin:online-group-cohort-post-retry",
    limit: 10,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    const cohortId = typeof body?.cohortId === "string" ? body.cohortId.trim() : "";
    if (!cohortId) return jsonErrorNoStore("invalid_request_body", { status: 400 });

    return jsonNoStore(await retryCohortClosurePost(cohortId));
  } catch (error) {
    logSafeError("Failed to retry a cohort closure post", error);
    return jsonErrorNoStore("cohort_post_retry_failed", { status: 500 });
  }
}
