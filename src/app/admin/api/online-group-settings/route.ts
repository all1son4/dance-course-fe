import {
  listRecentOnlineGroupCampaigns,
  saveOnlineGroupSettings,
} from "@/db/online-group-campaigns";
import { readAdminWrite, refuseAdminRead } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 8 * 1024;

type SaveSettingsBody = {
  inspirationChatId?: string;
  mainChatId?: string;
  startsAt?: string;
  title?: string;
};

const normalizeText = (value: string | null | undefined, maxLength: number) =>
  (value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);

const serializeCampaign = (campaign: {
  createdAt: Date;
  id: string;
  libraryChatId: string;
  regularChatId: string;
  startsAt: Date;
  status: string;
  title: string;
}) => ({
  createdAt: campaign.createdAt.toISOString(),
  id: campaign.id,
  inspirationChatId: campaign.libraryChatId,
  mainChatId: campaign.regularChatId,
  startsAt: campaign.startsAt.toISOString(),
  status: campaign.status,
  title: campaign.title,
});

export async function GET(request: Request) {
  const refused = await refuseAdminRead(request);
  if (refused) return refused;

  try {
    const campaigns = await listRecentOnlineGroupCampaigns();

    return jsonNoStore({
      campaigns: campaigns.map(serializeCampaign),
    });
  } catch (error) {
    logSafeError("Failed to load Online Group settings", error);
    return jsonErrorNoStore("online_group_settings_unavailable", { status: 500 });
  }
}

export async function POST(request: Request) {
  const write = await readAdminWrite<SaveSettingsBody>(request, {
    keyPrefix: "admin:online-group-settings",
    limit: 20,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    const { campaign, inspirationChat, isReused, mainChat } =
      await saveOnlineGroupSettings({
        inspirationChatId: normalizeText(body.inspirationChatId, 80),
        mainChatId: normalizeText(body.mainChatId, 80),
        startsAt: body.startsAt ?? "",
        title: normalizeText(body.title, 140),
      });

    return jsonNoStore({
      campaign: {
        ...serializeCampaign(campaign),
        inspirationChatTitle: inspirationChat.title,
        mainChatTitle: mainChat.title,
      },
      reused: isReused,
      status: "ready",
    });
  } catch (error) {
    const errorCode = error instanceof Error ? error.message : "";
    const clientErrors = new Set([
      "invalid_start_date",
      "inspiration_chat_is_fixed",
      "missing_chat_selection",
      "online_group_cohort_closed",
      "online_group_cohort_main_chat_fixed",
      "online_group_cohort_start_has_continuations",
      "same_main_and_inspiration_chat",
      "telegram_chat_not_registered",
    ]);

    if (clientErrors.has(errorCode)) {
      return jsonErrorNoStore(errorCode, { status: 400 });
    }

    logSafeError("Failed to save Online Group settings", error);
    return jsonErrorNoStore("online_group_settings_failed", { status: 500 });
  }
}
