import { searchAdmin } from "@/db/admin-search";
import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

/**
 * The search in the top bar. A POST: what is typed is often an email, which never ends
 * up in an address or a request log. It asks while the admin types, hence the limit.
 */
export async function POST(request: Request) {
  const write = await readAdminWrite<{ query?: unknown }>(request, {
    keyPrefix: "admin:search",
    limit: 120,
    maxBodyBytes: 2 * 1024,
  });
  if (write.response) return write.response;
  if (typeof write.body.query !== "string") {
    return jsonErrorNoStore("invalid_request_body", { status: 400 });
  }

  try {
    return jsonNoStore(await searchAdmin(write.body.query));
  } catch (error) {
    logSafeError("Failed to search the admin", error);
    return jsonErrorNoStore("search_failed", { status: 500 });
  }
}
