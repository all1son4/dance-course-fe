import { SELLABLE_PRODUCTS } from "@/constants/sellable-products";
import {
  readAdminWrite,
  refuseAdminAction,
  refuseAdminRead,
} from "@/lib/admin/route-guard";
import {
  deliverFirstTouchSalesStartCampaign,
  excludeEmailCampaignLead,
  FIRST_TOUCH_SALES_START_CAMPAIGN_KEY,
  getEmailCampaignAdminSnapshot,
} from "@/lib/email-campaigns";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";
import { getProductSaleState } from "@/lib/sales-availability";

const FIRST_TOUCH_PRODUCT = SELLABLE_PRODUCTS["first-touch"];

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;

export async function GET(request: Request) {
  const refused = await refuseAdminRead(request, {
    keyPrefix: "admin:first-touch-broadcast:read",
    limit: 60,
  });
  if (refused) return refused;

  try {
    const snapshot = await getEmailCampaignAdminSnapshot(
      FIRST_TOUCH_SALES_START_CAMPAIGN_KEY,
    );

    return jsonNoStore({
      ...snapshot,
    });
  } catch (error) {
    logSafeError("Failed to load First Touch broadcast stats", error);

    return jsonErrorNoStore("first_touch_broadcast_stats_failed", { status: 500 });
  }
}

export async function POST(request: Request) {
  const refused = await refuseAdminAction(request, {
    keyPrefix: "admin:first-touch-broadcast:send",
    limit: 10,
  });
  if (refused) return refused;

  try {
    // The campaign email carries a checkout link. Sending it for a product whose
    // sales are closed would hand out a link that only ends in an error.
    const saleState = await getProductSaleState(FIRST_TOUCH_PRODUCT.id);

    if (saleState === "unavailable") {
      return jsonErrorNoStore("sales_state_unavailable", { status: 503 });
    }

    if (saleState === "closed") {
      return jsonErrorNoStore("product_sales_closed", { status: 409 });
    }

    const result = await deliverFirstTouchSalesStartCampaign();
    const snapshot = await getEmailCampaignAdminSnapshot(
      FIRST_TOUCH_SALES_START_CAMPAIGN_KEY,
    );

    return jsonNoStore({
      audience: snapshot.audience,
      result,
      stats: snapshot.stats,
    });
  } catch (error) {
    logSafeError("Failed to deliver First Touch broadcast", error);

    return jsonErrorNoStore("first_touch_broadcast_failed", { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const write = await readAdminWrite<{ leadId?: string; scope?: string }>(request, {
    keyPrefix: "admin:first-touch-broadcast:exclude",
    limit: 40,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;
  const leadId = body?.leadId?.trim() ?? "";
  const scope =
    body?.scope === "global" ? "global" : body?.scope === "campaign" ? "campaign" : null;

  if (!body || !leadId || !scope) {
    return jsonErrorNoStore("invalid_request_body", { status: 400 });
  }

  try {
    const result = await excludeEmailCampaignLead({
      campaignKey: FIRST_TOUCH_SALES_START_CAMPAIGN_KEY,
      leadId,
      scope,
    });

    if (result.status === "not_found") {
      return jsonErrorNoStore("lead_not_found", { status: 404 });
    }

    if (result.status === "delivery_in_progress") {
      return jsonErrorNoStore("broadcast_in_progress", { status: 409 });
    }

    if (result.status === "not_actionable") {
      return jsonErrorNoStore("lead_not_actionable", { status: 409 });
    }

    return jsonNoStore({
      audience: result.snapshot.audience,
      exclusion: { leadId, scope: result.scope },
      stats: result.snapshot.stats,
    });
  } catch (error) {
    logSafeError("Failed to exclude First Touch broadcast lead", error);

    return jsonErrorNoStore("first_touch_broadcast_exclusion_failed", { status: 500 });
  }
}
