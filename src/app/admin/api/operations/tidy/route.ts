import { dismissDeadLetter } from "@/db/admin-operations";
import { archiveOperationalEventGroup } from "@/db/operational-events";
import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;

type TidyBody = {
  action?: unknown;
  area?: unknown;
  code?: unknown;
  event?: unknown;
  key?: unknown;
  queue?: unknown;
};

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.slice(0, max) : null;

/**
 * Tidying «Система»: «Убрать» hides an event group of the journal until it happens
 * again; «Решено» takes a dead letter out of the alerts. Nothing is deleted.
 */
export async function POST(request: Request) {
  const write = await readAdminWrite<TidyBody>(request, {
    keyPrefix: "admin:operations-tidy",
    limit: 30,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    if (body?.action === "archive_event") {
      const area = text(body.area, 20);
      const event = text(body.event, 200);
      const code = text(body.code, 120);
      if (!area || !event || code === null) {
        return jsonErrorNoStore("invalid_request_body", { status: 400 });
      }
      const archived = await archiveOperationalEventGroup({ area, code, event });
      return jsonNoStore({ status: archived > 0 ? "archived" : "not_found" });
    }

    if (body?.action === "dismiss_dead_letter") {
      const queue = body.queue === "inbox" || body.queue === "outbox" ? body.queue : null;
      const key = text(body.key, 300)?.trim();
      if (!queue || !key)
        return jsonErrorNoStore("invalid_request_body", { status: 400 });
      const dismissed = await dismissDeadLetter({ key, queue });
      return jsonNoStore({ status: dismissed ? "dismissed" : "not_found" });
    }

    return jsonErrorNoStore("invalid_action", { status: 400 });
  } catch (error) {
    logSafeError("Failed to tidy the system journal", error);
    return jsonErrorNoStore("operations_tidy_failed", { status: 500 });
  }
}
