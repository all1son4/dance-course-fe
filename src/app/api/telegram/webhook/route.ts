import { upsertRegisteredTelegramChat } from "@/db/renewal-campaigns";
import {
  areEqualInTimingSafeWay,
  isPayloadTooLarge,
  jsonErrorNoStore,
  jsonNoStore,
  parseJsonBody,
} from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";
import {
  getTelegramChatMember,
  sendTelegramMessage,
  type TelegramChatMember,
} from "@/lib/telegram/bot-api";
import { syncTelegramChannelMembership } from "@/lib/telegram/channel-membership";
import { isActiveTelegramMember } from "@/lib/telegram/chat-membership";
import { getTelegramWebhookSecret, isTelegramBotConfigured } from "@/lib/telegram/config";
import { syncOnlineGroupMembership } from "@/lib/telegram/online-group-membership";

export const runtime = "nodejs";

const MAX_TELEGRAM_WEBHOOK_BODY_BYTES = 512 * 1024;

type TelegramIncomingMessage = {
  chat?: {
    id?: number;
    title?: string;
    type?: string;
  };
  from?: {
    id?: number;
    username?: string;
  };
  text?: string;
};

type TelegramChatMemberUpdate = {
  chat?: {
    id?: number;
    type?: string;
  };
  invite_link?: {
    invite_link?: string;
  };
  new_chat_member?: TelegramChatMember;
  old_chat_member?: TelegramChatMember;
};

type TelegramUpdate = {
  chat_member?: TelegramChatMemberUpdate;
  message?: TelegramIncomingMessage;
};

type TelegramMessageContext = {
  chatId: number;
  chatType: string;
  message: TelegramIncomingMessage;
  normalizedCommand: string;
  telegramUserId: string;
  telegramUsername: string;
};

type TelegramMessageEnvelope = Pick<
  TelegramMessageContext,
  "chatId" | "chatType" | "message" | "telegramUserId"
>;

type TelegramMembershipStatus = "joined" | "left";

/** The bot answers one command, /register_chat, and only in a group; private messages get no reply. */
const REGISTER_CHAT_COMMAND = "/register_chat";

// Chat registration is the admins' command: its replies are always Russian.
const ADMIN_CHAT_COPY = {
  groupRegistered: "Чат зарегистрирован для продлений.",
  groupRegistrationForbidden:
    "Зарегистрировать чат может только его владелец или администратор.",
} as const;

const getOkWebhookResponse = () =>
  jsonNoStore({
    ok: true,
  });

const validateTelegramWebhookRequest = (request: Request): Response | null => {
  if (isPayloadTooLarge(request, MAX_TELEGRAM_WEBHOOK_BODY_BYTES)) {
    return jsonErrorNoStore("payload_too_large", { status: 413 });
  }

  if (!isTelegramBotConfigured()) {
    return jsonNoStore({
      ignored: true,
      ok: true,
      reason: "telegram_bot_not_configured",
    });
  }

  const webhookSecret = getTelegramWebhookSecret();
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction && !webhookSecret) {
    console.error("TELEGRAM_WEBHOOK_SECRET is required in production");

    return jsonErrorNoStore("missing_webhook_secret", { status: 500 });
  }

  if (!webhookSecret) {
    return null;
  }

  const receivedSecret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";

  if (!areEqualInTimingSafeWay(receivedSecret, webhookSecret)) {
    return jsonErrorNoStore("invalid_webhook_secret", { status: 401 });
  }

  return null;
};

const getTelegramMembershipStatus = ({
  newMember,
  oldMember,
}: {
  newMember: TelegramChatMember | undefined;
  oldMember: TelegramChatMember | undefined;
}): TelegramMembershipStatus | null => {
  const wasActive = isActiveTelegramMember(oldMember);
  const isActive = isActiveTelegramMember(newMember);

  if (!wasActive && isActive) {
    return "joined";
  }

  if (wasActive && !isActive) {
    return "left";
  }

  return null;
};

const syncTelegramMembershipProviders = async ({
  chatId,
  chatMemberUpdate,
  membershipStatus,
  telegramUserId,
  telegramUsername,
}: {
  chatId: string;
  chatMemberUpdate: TelegramChatMemberUpdate;
  membershipStatus: TelegramMembershipStatus;
  telegramUserId: string;
  telegramUsername: string;
}): Promise<void> => {
  // Only a join carries the invite link that tells whose access it was.
  const membership = {
    chatId,
    inviteLink:
      membershipStatus === "joined"
        ? (chatMemberUpdate.invite_link?.invite_link ?? "")
        : undefined,
    membershipStatus,
    telegramUserId,
    telegramUsername,
  };

  if (!(await syncOnlineGroupMembership(membership))) {
    await syncTelegramChannelMembership(membership);
  }
};

const handleTelegramChatMemberUpdate = async (
  chatMemberUpdate: TelegramChatMemberUpdate,
): Promise<Response> => {
  const chatId = chatMemberUpdate.chat?.id;
  const newMember = chatMemberUpdate.new_chat_member;
  const telegramUserId = newMember?.user?.id ? String(newMember.user.id) : "";

  if (chatId && telegramUserId) {
    const membershipStatus = getTelegramMembershipStatus({
      newMember,
      oldMember: chatMemberUpdate.old_chat_member,
    });

    if (membershipStatus) {
      await syncTelegramMembershipProviders({
        chatId: String(chatId),
        chatMemberUpdate,
        membershipStatus,
        telegramUserId,
        telegramUsername: newMember?.user?.username ?? "",
      });
    }
  }

  return getOkWebhookResponse();
};

const handleTelegramGroupMessage = async ({
  chatId,
  chatType,
  message,
  normalizedCommand,
  telegramUserId,
  telegramUsername,
}: TelegramMessageContext): Promise<Response> => {
  if (normalizedCommand !== REGISTER_CHAT_COMMAND) {
    return getOkWebhookResponse();
  }

  const requestingMember = await getTelegramChatMember({
    chatId: String(chatId),
    userId: telegramUserId,
  });

  if (
    requestingMember.status !== "administrator" &&
    requestingMember.status !== "creator"
  ) {
    await sendTelegramMessage({
      chatId,
      text: ADMIN_CHAT_COPY.groupRegistrationForbidden,
    });

    return getOkWebhookResponse();
  }

  const savedChat = await upsertRegisteredTelegramChat({
    chatId: String(chatId),
    registeredByTelegramUserId: telegramUserId,
    registeredByTelegramUsername: telegramUsername,
    title: message.chat?.title ?? String(chatId),
    type: chatType,
  });

  await sendTelegramMessage({
    chatId,
    text: `${ADMIN_CHAT_COPY.groupRegistered}\n${savedChat.title}\nID: ${savedChat.chatId}`,
  });

  return getOkWebhookResponse();
};

const getTelegramMessageEnvelope = (
  update: TelegramUpdate | null,
): TelegramMessageEnvelope | null => {
  const message = update?.message;
  const chatId = message?.chat?.id;
  const chatType = message?.chat?.type ?? "";
  const telegramUserId = message?.from?.id ? String(message.from.id) : "";

  if (!message || !chatId || !telegramUserId) {
    return null;
  }

  return {
    chatId,
    chatType,
    message,
    telegramUserId,
  };
};

const handleTelegramMessage = async (
  update: TelegramUpdate | null,
): Promise<Response> => {
  const envelope = getTelegramMessageEnvelope(update);

  // Nobody is meant to write to the bot: a private message gets no reply.
  if (!envelope || envelope.chatType === "private") {
    return getOkWebhookResponse();
  }

  const { chatId, chatType, message, telegramUserId } = envelope;
  const text = message.text?.trim() ?? "";
  const [command = ""] = text.split(/\s+/, 1);

  return handleTelegramGroupMessage({
    chatId,
    chatType,
    message,
    normalizedCommand: command.split("@")[0]?.trim() ?? "",
    telegramUserId,
    telegramUsername: message.from?.username?.trim() ?? "",
  });
};

export async function POST(request: Request) {
  const validationError = validateTelegramWebhookRequest(request);

  if (validationError) {
    return validationError;
  }

  try {
    const { body: update, errorResponse: bodyErrorResponse } =
      await parseJsonBody<TelegramUpdate>(request, MAX_TELEGRAM_WEBHOOK_BODY_BYTES);

    if (bodyErrorResponse) {
      return bodyErrorResponse;
    }
    const chatMemberUpdate = update?.chat_member;

    if (chatMemberUpdate) {
      return await handleTelegramChatMemberUpdate(chatMemberUpdate);
    }

    return await handleTelegramMessage(update);
  } catch (error) {
    // No message to the chat: the 500 makes Telegram deliver the update again.
    logSafeError("Failed to process Telegram webhook", error);

    return jsonErrorNoStore("telegram_webhook_failed", { status: 500 });
  }
}
