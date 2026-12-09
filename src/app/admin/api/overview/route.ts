import { getAdminOverview } from "@/lib/admin/overview";
import { refuseAdminRead } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

/** The control centre's home: attention list, numbers, events and section badges. */
export async function GET(request: Request) {
  const refused = await refuseAdminRead(request);
  if (refused) return refused;

  try {
    return jsonNoStore(await getAdminOverview());
  } catch (error) {
    logSafeError("Failed to load the admin overview", error);
    return jsonErrorNoStore("overview_unavailable", { status: 500 });
  }
}
