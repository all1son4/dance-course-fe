import {
  areEqualInTimingSafeWay,
  jsonErrorNoStore,
  jsonNoStore,
} from "@/lib/http-security";

import { runDailyMaintenance } from "./_lib/run-daily-maintenance";

export const runtime = "nodejs";
export const maxDuration = 300;

const isAuthorizedCronRequest = (request: Request) => {
  const configuredSecret = process.env.CRON_SECRET?.trim() ?? "";
  const isProduction = process.env.NODE_ENV === "production";

  if (!configuredSecret) {
    return !isProduction;
  }

  const receivedAuthorization = request.headers.get("authorization")?.trim() ?? "";

  return areEqualInTimingSafeWay(receivedAuthorization, `Bearer ${configuredSecret}`);
};

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return jsonErrorNoStore("unauthorized", { status: 401 });
  }

  const { body, status } = await runDailyMaintenance(new Date());

  return jsonNoStore(body, { status });
}
