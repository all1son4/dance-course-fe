import { CircleAlert } from "lucide-react";
import { useState } from "react";

import type { CohortOverview } from "@/lib/online-group/cohort-admin";

import type { CloseCohortInput, CloseCohortResult } from "../hooks/use-cohorts-admin";
import { plural } from "../lib/admin.utils";
import {
  cohortStatus,
  findPreviousCohort,
  isRunning,
  orderCohorts,
} from "../lib/cohorts-view";
import { List } from "../styles/cohorts.styles";
import { ConfirmDialog, SheetDialog, useToast } from "../ui/feedback";
import { AdminButton, Callout, EmptyState, Panel, Skeleton } from "../ui/primitives";
import { CloseCohortDialog } from "./close-cohort-dialog";
import { CohortRecordCard } from "./cohort-record-card";
import {
  CohortTransitionBanner,
  CohortTransitionGuide,
  initialNextCohortInput,
  type NextCohortInput,
  type RenewalLinkKind,
} from "./cohort-transition-guide";
import { NextCohortDialog } from "./next-cohort-dialog";

type CohortsPanelProps = {
  cohorts: CohortOverview[] | null;
  /** The last load failed; without data the panel says so instead of loading forever. */
  failed: boolean;
  isClosing: boolean;
  /** When the cohorts were fetched: "has it started" is judged at that moment. */
  loadedAt: number;
  onClose: (
    input: CloseCohortInput,
  ) => Promise<{ ok: true; result: CloseCohortResult } | { ok: false; message: string }>;
  onClosed: () => void;
  onReload: () => Promise<void> | void;
  onRetryPost: (cohortId: string) => Promise<boolean>;
  chats: { chatId: string; title: string }[];
  libraryChatId: string;
  onCreateNextCohort: (
    previous: CohortOverview,
    input: NextCohortInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onCreateRenewalLink: (
    cohort: CohortOverview,
    kind: RenewalLinkKind,
  ) => Promise<boolean>;
  onSetDurationWeeks: (cohortId: string, durationWeeks: number) => Promise<boolean>;
  onSetPreviousChatRemoval: (cohortId: string, enabled: boolean) => Promise<boolean>;
  onUnauthorized: () => void;
  retryingId: string;
};

/** The cohort records and the "Закрыть поток" window (section 6.2). */
export const CohortsPanel = ({
  cohorts,
  failed,
  isClosing,
  loadedAt,
  onClose,
  onClosed,
  onReload,
  onRetryPost,
  chats,
  libraryChatId,
  onCreateNextCohort,
  onCreateRenewalLink,
  onSetDurationWeeks,
  onSetPreviousChatRemoval,
  onUnauthorized,
  retryingId,
}: CohortsPanelProps) => {
  const toast = useToast();
  const [switchingId, setSwitchingId] = useState("");
  // HUB-D50: the length being typed per cohort, until it is saved.
  const [durationDrafts, setDurationDrafts] = useState<Record<string, string>>({});
  const [savingDurationId, setSavingDurationId] = useState("");

  const isDurationInvalid = (cohortId: string) => {
    const draft = durationDrafts[cohortId];
    if (draft === undefined) return false;
    const weeks = Number(draft);
    return !Number.isInteger(weeks) || weeks < 1 || weeks > 26;
  };

  const saveDuration = async (cohort: CohortOverview) => {
    const weeks = Number(durationDrafts[cohort.id]);
    if (isDurationInvalid(cohort.id)) return;
    setSavingDurationId(cohort.id);
    const ok = await onSetDurationWeeks(cohort.id, weeks);
    setSavingDurationId("");
    if (ok) {
      setDurationDrafts((drafts) => {
        const rest = { ...drafts };
        delete rest[cohort.id];
        return rest;
      });
      toast({
        tone: "success",
        title: `Длительность: ${weeks} ${plural(weeks, "неделя", "недели", "недель")}.`,
      });
    } else {
      toast({ tone: "danger", title: "Не получилось сохранить. Попробуй ещё раз." });
    }
  };

  // Switching removal on means the bot will remove people from the previous chat:
  // it asks first. Switching it off is harmless.
  const [removalConfirm, setRemovalConfirm] = useState<CohortOverview | null>(null);

  const switchPreviousChatRemoval = async (cohort: CohortOverview, enabled: boolean) => {
    if (enabled && removalConfirm?.id !== cohort.id) {
      setRemovalConfirm(cohort);
      return;
    }
    setRemovalConfirm(null);
    setSwitchingId(cohort.id);
    const ok = await onSetPreviousChatRemoval(cohort.id, enabled);
    setSwitchingId("");
    if (!ok)
      toast({ tone: "danger", title: "Не получилось переключить. Попробуй ещё раз." });
  };
  const [closing, setClosing] = useState<CohortOverview | null>(null);
  // Every opening mounts the «Закрыть поток» window afresh, so its fields start
  // from the cohort being closed.
  const [closeWindowKey, setCloseWindowKey] = useState(0);

  const ordered = orderCohorts(cohorts ?? [], loadedAt);
  // The running cohort: the transition guide walks it into the next one.
  const running = ordered.find((cohort) => isRunning(cohort, loadedAt));
  const [creatingKind, setCreatingKind] = useState<RenewalLinkKind | "">("");
  const [transitionOpen, setTransitionOpen] = useState(false);
  // The newest cohort record: the one a «следующий поток» would follow.
  const latest = [...(cohorts ?? [])].sort(
    (left, right) => Date.parse(right.startsAt) - Date.parse(left.startsAt),
  )[0];
  const [nextForm, setNextForm] = useState<NextCohortInput | null>(null);
  const [nextError, setNextError] = useState("");
  const [isCreatingNext, setIsCreatingNext] = useState(false);
  // A chat that already belongs to a cohort, or the library chat, cannot start one.
  const freeChats = chats.filter(
    (chat) =>
      chat.chatId !== libraryChatId &&
      !(cohorts ?? []).some((cohort) => cohort.mainChatId === chat.chatId),
  );

  const submitNextCohort = async () => {
    if (!latest || !nextForm) return;
    setIsCreatingNext(true);
    setNextError("");
    const outcome = await onCreateNextCohort(latest, nextForm);
    setIsCreatingNext(false);
    if (!outcome.ok) {
      setNextError(outcome.message);
      return;
    }
    setNextForm(null);
    toast({ tone: "success", title: `«${nextForm.title}» заведён` });
  };

  const createRenewalLink = async (kind: RenewalLinkKind) => {
    if (!running) return;
    setCreatingKind(kind);
    const ok = await onCreateRenewalLink(running, kind);
    setCreatingKind("");
    toast(
      ok
        ? {
            tone: "success",
            title: `Ссылка ${kind === "plus" ? "Plus" : "Standard"} готова`,
          }
        : { tone: "danger", title: "Не получилось создать ссылку. Попробуй ещё раз." },
    );
  };

  const openCloseWindow = (cohort: CohortOverview) => {
    setClosing(cohort);
    setCloseWindowKey((key) => key + 1);
  };

  return (
    <Panel title="Потоки" description="Записи потоков: даты, продажи, ссылки и закрытие.">
      {failed && cohorts && (
        <Callout tone="warning" title="Список не обновился">
          Показаны данные прошлой загрузки.{" "}
          <AdminButton size="sm" onClick={() => void onReload()}>
            Повторить
          </AdminButton>
        </Callout>
      )}
      {!cohorts && failed ? (
        <EmptyState
          icon={<CircleAlert aria-hidden />}
          title="Не удалось загрузить потоки"
          text="Остальные разделы работают. Попробуй ещё раз через минуту."
          action={<AdminButton onClick={() => void onReload()}>Повторить</AdminButton>}
        />
      ) : !cohorts ? (
        <List>
          <Skeleton $height={160} />
          <Skeleton $height={120} />
        </List>
      ) : ordered.length === 0 ? (
        <EmptyState
          title="Записей потоков пока нет"
          text="Потоков пока нет. Напиши разработчику: первый поток заводится вместе с ним."
        />
      ) : (
        <List>
          <CohortTransitionBanner
            latest={latest}
            running={running}
            onOpenTransition={() => setTransitionOpen(true)}
            onCreateNext={() => {
              if (!latest) return;
              setNextError("");
              setNextForm(initialNextCohortInput(latest));
            }}
          />
          {ordered.map((cohort) => (
            <CohortRecordCard
              key={cohort.id}
              cohort={cohort}
              status={cohortStatus(cohort, ordered, loadedAt)}
              isCurrent={isRunning(cohort, loadedAt)}
              previous={findPreviousCohort(cohorts, cohort)}
              loadedAt={loadedAt}
              durationDraft={durationDrafts[cohort.id]}
              durationInvalid={isDurationInvalid(cohort.id)}
              savingDuration={savingDurationId === cohort.id}
              onDurationDraftChange={(value) =>
                setDurationDrafts((drafts) => ({ ...drafts, [cohort.id]: value }))
              }
              onSaveDuration={() => void saveDuration(cohort)}
              switching={switchingId === cohort.id}
              onSwitchRemoval={(enabled) =>
                void switchPreviousChatRemoval(cohort, enabled)
              }
              retrying={retryingId === cohort.id}
              onRetryPost={onRetryPost}
              onOpenClose={() => openCloseWindow(cohort)}
              onUnauthorized={onUnauthorized}
            />
          ))}
        </List>
      )}

      <ConfirmDialog
        open={removalConfirm !== null}
        title="Удалять из чата прошлого потока?"
        description={
          removalConfirm
            ? `Каждый, кто войдёт в «${removalConfirm.mainChatTitle}» по своей покупке, будет удалён из «${
                findPreviousCohort(cohorts, removalConfirm)?.mainChatTitle ??
                "чата прошлого потока"
              }». Админов и создателя чата бот не трогает.`
            : ""
        }
        confirmLabel="Включить"
        tone="danger"
        onCancel={() => setRemovalConfirm(null)}
        onConfirm={() => {
          if (removalConfirm) void switchPreviousChatRemoval(removalConfirm, true);
        }}
      />
      <CloseCohortDialog
        key={closeWindowKey}
        closing={closing}
        isClosing={isClosing}
        loadedAt={loadedAt}
        onClose={onClose}
        onClosed={onClosed}
        onDismiss={() => setClosing(null)}
      />
      {running?.next && (
        <SheetDialog
          open={transitionOpen}
          onClose={() => setTransitionOpen(false)}
          title={`Переход «${running.title}» → «${running.next.title}»`}
        >
          <CohortTransitionGuide
            cohort={running}
            creatingKind={creatingKind}
            onCreateLink={(kind) => void createRenewalLink(kind)}
            onOpenClose={() => {
              setTransitionOpen(false);
              openCloseWindow(running);
            }}
          />
        </SheetDialog>
      )}
      {latest && nextForm && (
        <NextCohortDialog
          chats={freeChats}
          error={nextError}
          isCreating={isCreatingNext}
          latest={latest}
          value={nextForm}
          onChange={setNextForm}
          onClose={() => setNextForm(null)}
          onSubmit={() => void submitNextCohort()}
        />
      )}
    </Panel>
  );
};
