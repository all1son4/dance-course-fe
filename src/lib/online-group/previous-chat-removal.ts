import { getDatabase } from "@/db/client";
import { isPreviousChatRemovalEnabled } from "@/db/previous-chat-removal";
import type { ClaimedOutboxJob } from "@/db/transactional-outbox";
import { nonRetryable } from "@/db/transactional-outbox";
import { getTelegramChatMember } from "@/lib/telegram/bot-api";
import { kickUnexpectedMember } from "@/lib/telegram/bot-api";
import { isUnknownChatParticipantError } from "@/lib/telegram/chat-membership";

/**
 * HUB-D44, plan section 6.5: removes the buyer from the previous cohort's chat with
 * a short ban, so the person could come back by a valid invite later. The creator,
 * administrators and anyone already gone are left alone; a failed role check is
 * retried, never guessed (section 6.6).
 */
export const deliverPreviousChatRemoval = async (job: ClaimedOutboxJob) => {
  const cohortId = typeof job.payload.cohortId === "string" ? job.payload.cohortId : "";
  const previousChatId =
    typeof job.payload.previousChatId === "string" ? job.payload.previousChatId : "";
  const telegramUserId =
    typeof job.payload.telegramUserId === "string" ? job.payload.telegramUserId : "";

  if (!cohortId || !previousChatId || !telegramUserId) {
    throw nonRetryable("previous_chat_removal_payload_invalid");
  }

  if (!(await isPreviousChatRemovalEnabled(getDatabase(), cohortId))) {
    return { skipped: true };
  }

  let member: Awaited<ReturnType<typeof getTelegramChatMember>>;
  try {
    member = await getTelegramChatMember({
      chatId: previousChatId,
      userId: telegramUserId,
    });
  } catch (error) {
    // Someone new to the cohorts was never in the previous chat: nothing to remove.
    if (isUnknownChatParticipantError(error)) {
      return { skipped: true };
    }
    throw error;
  }
  const status = member?.status?.trim() ?? "";

  if (status !== "member" && status !== "restricted") {
    return { skipped: true };
  }

  await kickUnexpectedMember(previousChatId, telegramUserId);

  return { externalMessageId: null };
};
