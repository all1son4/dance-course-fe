import { listActiveTelegramChats } from "@/db/renewal-campaigns";
import { refuseAdminRead } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const refused = await refuseAdminRead(request);
  if (refused) return refused;

  try {
    const chats = await listActiveTelegramChats();

    return jsonNoStore({
      chats: chats.map((chat) => ({
        chatId: chat.chatId,
        title: chat.title,
        type: chat.type,
        updatedAt: chat.updatedAt.toISOString(),
      })),
    });
  } catch (error) {
    logSafeError("Failed to list Telegram chats", error);

    return jsonErrorNoStore("telegram_chats_unavailable", { status: 500 });
  }
}
