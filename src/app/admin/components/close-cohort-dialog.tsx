import { CircleAlert } from "lucide-react";
import { useState } from "react";

import type { CohortOverview } from "@/lib/online-group/cohort-admin";

import type { CloseCohortInput, CloseCohortResult } from "../hooks/use-cohorts-admin";
import { formatDayMonth, plural } from "../lib/admin.utils";
import { formatWarsawDay } from "../lib/cohorts-view";
import { Facts, PostEditor } from "../styles/cohorts.styles";
import { ConfirmDialog, useToast } from "../ui/feedback";
import { Checkbox } from "../ui/forms";
import { AdminButton, Callout, FieldNote, Muted, Row, Stack } from "../ui/primitives";
import { TelegramPostPreview } from "./telegram-post-preview";

/**
 * The «Закрыть поток» window. The panel mounts it afresh on every opening, so the
 * fields start from the cohort being closed.
 */
export const CloseCohortDialog = ({
  closing,
  isClosing,
  loadedAt,
  onClose,
  onClosed,
  onDismiss,
}: {
  closing: CohortOverview | null;
  isClosing: boolean;
  loadedAt: number;
  onClose: (
    input: CloseCohortInput,
  ) => Promise<{ ok: true; result: CloseCohortResult } | { ok: false; message: string }>;
  onClosed: () => void;
  /** Closes the window: on cancel and after the cohort is closed. */
  onDismiss: () => void;
}) => {
  const toast = useToast();
  const [lessonsCleared, setLessonsCleared] = useState(false);
  const [openNext, setOpenNext] = useState(Boolean(closing?.next));
  const [publish, setPublish] = useState(Boolean(closing?.draftPost));
  const [pin, setPin] = useState(true);
  const [postText, setPostText] = useState(closing?.draftPost ?? "");
  const [isEditingPost, setIsEditingPost] = useState(false);
  const [closeError, setCloseError] = useState("");

  const confirmClose = async () => {
    if (!closing) return;
    setCloseError("");
    const outcome = await onClose({
      cohortId: closing.id,
      confirmationTitle: closing.title,
      lessonsCleared,
      openNextCohortSales: openNext && Boolean(closing.next),
      post: publish && postText.trim() ? { pin, text: postText } : null,
    });
    if (!outcome.ok) {
      setCloseError(outcome.message);
      return;
    }
    const { result } = outcome;
    onDismiss();
    toast({
      tone: result.postStatus && result.postStatus !== "sent" ? "warning" : "success",
      title: `«${closing.title}» закрыт`,
      description:
        result.postStatus && result.postStatus !== "sent"
          ? "Пост не отправился. Повтори его в карточке потока."
          : result.nextCohortSalesOpened
            ? "Продажи следующего потока открыты."
            : undefined,
    });
    if (result.campaignSwitch === "failed") {
      toast({
        tone: "danger",
        title: "Следующий поток не стал текущим",
        description:
          "Открой «Настройки потока» → «Исправить название или дату», сохрани без изменений, и следующий поток станет текущим. Пока этого нет, ссылки продления не открывают оплату.",
      });
    }
    if (result.continuations.failures.length > 0) {
      toast({
        tone: "danger",
        title: `У ${result.continuations.failures.length} покупок библиотеки не проставились даты`,
        description: "Они видны в разделе Inspiration Hub. Напиши разработчику.",
      });
    }
    onClosed();
  };

  return (
    <ConfirmDialog
      open={closing !== null}
      title={closing ? `Закрыть «${closing.title}»` : ""}
      description="Закрытие нельзя отменить. Люди останутся в чате до старта следующего потока, но уроков там уже не будет."
      confirmLabel="Закрыть поток"
      tone="danger"
      busy={isClosing}
      requireText={closing?.title}
      confirmDisabled={!lessonsCleared}
      onCancel={onDismiss}
      onConfirm={() => void confirmClose()}
    >
      {closing && (
        <Stack $gap={12}>
          <Facts $rows>
            <div>
              <small>Уроки потока недоступны с</small>
              <b>завтра, 00:00 по Варшаве</b>
            </div>
            <div>
              <small>Библиотека у Plus до</small>
              <b>{formatWarsawDay(closing.plusHubLastDay)}</b>
            </div>
            <div>
              <small>Купили библиотеку после потока</small>
              <b>{closing.facts.continuations}</b>
            </div>
          </Facts>
          {closing.facts.legacyPlusHubRights > 0 && (
            <Callout tone="info" icon={<CircleAlert aria-hidden />}>
              {closing.next
                ? `У ${closing.facts.legacyPlusHubRights} покупок Plus по старым условиям библиотека открыта до старта «${closing.next.title}» (${formatDayMonth(closing.next.startsAt)}). Дата поставится сама при закрытии.`
                : `У ${closing.facts.legacyPlusHubRights} покупок Plus по старым условиям библиотека открыта до старта следующего потока, а его пока нет. Сначала заведи следующий поток.`}
            </Callout>
          )}
          {!closing.next && (
            <Callout tone="warning" icon={<CircleAlert aria-hidden />}>
              Следующий поток не заведён, поэтому продажи открывать нечему.
            </Callout>
          )}
          {loadedAt < Date.parse(closing.plannedEndsAt) && (
            <Callout tone="warning" icon={<CircleAlert aria-hidden />}>
              По плану поток идёт до {formatDayMonth(closing.plannedEndsAt)} (
              {closing.durationWeeks}{" "}
              {plural(closing.durationWeeks, "неделя", "недели", "недель")}). Если закрыть
              сейчас, библиотека у Plus закончится раньше: через 7 дней после закрытия.
            </Callout>
          )}
          <Checkbox
            boxed
            checked={lessonsCleared}
            onChange={setLessonsCleared}
            label={<>Уроки из чата убраны</>}
            description={<>Сначала проверь, что они сохранены в библиотеке.</>}
          />
          {!lessonsCleared && (
            <FieldNote>
              Пока галочка «Уроки из чата убраны» не стоит, закрыть поток нельзя.
            </FieldNote>
          )}
          {closing.next && (
            <Checkbox
              boxed
              checked={openNext}
              onChange={setOpenNext}
              label={<>Открыть продажи «{closing.next.title}»</>}
              description={<>Старт {formatDayMonth(closing.next.startsAt)}.</>}
            />
          )}
          {closing.draftPost && (
            <>
              <Checkbox
                boxed
                checked={publish}
                onChange={setPublish}
                label={<>Опубликовать пост в чате потока</>}
                description={<>Бот отправит его сразу после закрытия.</>}
              />
              {publish && (
                <>
                  <Checkbox
                    boxed
                    checked={pin}
                    onChange={setPin}
                    label="Закрепить пост"
                  />
                  <Muted>
                    Пост на английском, потому что чаты международные. Цены и даты уже
                    подставлены, ссылки на оплату будут кнопками под постом.
                  </Muted>
                  {isEditingPost ? (
                    <>
                      <PostEditor
                        aria-label="Текст поста"
                        value={postText}
                        onChange={(event) => setPostText(event.target.value)}
                      />
                      <Muted>
                        *Звёздочки* делают текст жирным, ~тильды~ зачёркивают, строка с
                        «&gt; » в начале становится цитатой.
                      </Muted>
                    </>
                  ) : (
                    <TelegramPostPreview text={postText} buttons={closing.postButtons} />
                  )}
                  <Row>
                    <AdminButton
                      size="sm"
                      variant="secondary"
                      onClick={() => setIsEditingPost((editing) => !editing)}
                    >
                      {isEditingPost ? "Показать как в Telegram" : "Изменить текст"}
                    </AdminButton>
                  </Row>
                </>
              )}
            </>
          )}
          {closing.next && !closing.draftPost && !closing.closedAt && (
            <Callout tone="info" icon={<CircleAlert aria-hidden />}>
              Пост о закрытии не предложен: сначала создай ссылки продления в «Настроить
              переход».
            </Callout>
          )}
          {closeError && <Callout tone="danger">{closeError}</Callout>}
        </Stack>
      )}
    </ConfirmDialog>
  );
};
