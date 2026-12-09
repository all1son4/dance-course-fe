import { ChevronLeft } from "lucide-react";
import { useId, useState } from "react";

import { useSignupApi } from "../hooks/use-signup-api";
import { useSignupFormDraft } from "../hooks/use-signup-form-draft";
import { parseWarsawDateTimeInput } from "../lib/admin.utils";
import { type Draft } from "../lib/signup-form-editor";
import {
  bindingFromValue,
  formTitle,
  isTakingAnswers,
  signupErrorText,
  signupFormEndpoint,
  type SignupMark,
  type SignupQuestion,
} from "../lib/signup-forms";
import {
  BackLink,
  DangerText,
  EditorGrid,
  StickySave,
} from "../styles/signup-forms.styles";
import { ConfirmDialog } from "../ui/feedback";
import { AdminButton, Skeleton, Stack } from "../ui/primitives";
import { useSiteHost } from "../ui/use-site-host";
import { FormFieldsPanel, MarksPanel } from "./signup-form-fields";
import { FormHeader, LoadFailed } from "./signup-form-header";
import { NextRoundDialog, NextRoundPanel, RoundStatusPanel } from "./signup-form-round";
import { AddressPanel, CurrentRoundPanel, TextsPanel } from "./signup-form-settings";
import { useOpenRound } from "./signup-forms-shared";
import { SignupQuestionDialog } from "./signup-question-dialog";

/*
 * A form's card (mockup AdminEditor). Texts, address, binding, the round's name,
 * end and limit and the Telegram/country fields are saved together by
 * «Сохранить»; questions, marks and the round's open/close act at once. A round
 * action with unsaved edits saves them first, so what opens is what Anna sees.
 */

export const SignupFormEditor = ({
  formId,
  onAnswers,
  onBack,
  onDeleted,
  onDirtyChange,
  onUnauthorized,
}: {
  formId: string;
  onAnswers: () => void;
  onBack: () => void;
  onDeleted: () => void;
  /** Tells the page there are unsaved edits, so the menu asks before leaving. */
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized: () => void;
}) => {
  const { call, done, fail } = useSignupApi(onUnauthorized);
  const ids = useId();
  const host = useSiteHost();
  const { data, dirty, draft, failed, form, load, setDraft, setFailed } =
    useSignupFormDraft({ formId, onDirtyChange, onUnauthorized });
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [question, setQuestion] = useState<{
    open: boolean;
    value: SignupQuestion | null;
  }>({
    open: false,
    value: null,
  });
  const [removingMark, setRemovingMark] = useState<SignupMark | null>(null);
  const [nextRound, setNextRound] = useState<string | null>(null);
  const [nextRoundError, setNextRoundError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);

  const opener = useOpenRound({ formId, onOpened: () => void load(), onUnauthorized });

  if (failed) {
    return (
      <LoadFailed
        onBack={onBack}
        onRetry={() => {
          setFailed(false);
          void load();
        }}
      />
    );
  }
  if (!data || !form || !draft) {
    return (
      <Stack $gap={16}>
        <Skeleton $height={36} $width="40%" />
        <Skeleton $height={260} />
      </Stack>
    );
  }

  const round = form.round;
  const taking = isTakingAnswers(form.phase);
  const set = (patch: Partial<Draft>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));
  const leave = (next: () => void) => (dirty ? setLeaving(() => next) : next());

  /** Saves the draft; the error code comes back for the caller to show. */
  const persist = async (): Promise<string | null> => {
    const closesAt = draft.untilDate ? parseWarsawDateTimeInput(draft.closesAt) : null;
    if (draft.untilDate && !closesAt) {
      return draft.closesAt ? "closes_at_invalid" : "closes_at_required";
    }
    const seatLimit = draft.limited ? Number(draft.seatLimit) : null;
    if (seatLimit !== null && (!Number.isInteger(seatLimit) || seatLimit < 1)) {
      return "seat_limit_invalid";
    }
    setSaving(true);
    const sent = draft;
    const result = await call(signupFormEndpoint(formId), {
      body: {
        asksCountry: draft.asksCountry,
        asksTelegram: draft.asksTelegram,
        binding: bindingFromValue(draft.binding),
        descriptionEn: draft.descriptionEn,
        descriptionPl: draft.descriptionPl,
        descriptionRu: draft.descriptionRu,
        // The round as loaded: changed meanwhile in another tab, the save is refused.
        expectedRound: round
          ? {
              closesAt: round.closesAt,
              id: round.id,
              label: round.label,
              seatLimit: round.seatLimit,
            }
          : null,
        round: { closesAt, label: draft.label, seatLimit },
        slug: draft.slug,
        titleEn: draft.titleEn,
        titlePl: draft.titlePl,
        titleRu: draft.titleRu,
      },
      method: "PATCH",
    });
    setSaving(false);
    if (result.unauthorized) return "unauthorized";
    if (!result.ok) return result.errorCode;
    done("Сохранено");
    await load({ sent });
    return null;
  };

  const save = async () => {
    const error = await persist();
    if (error && error !== "unauthorized") fail(error);
    return error === null;
  };

  /** Errors stay inside the dialog: a toast would sit under its backdrop. */
  const startNextRound = async () => {
    if (nextRound === null) return;
    setNextRoundError("");
    const saveError = dirty ? await persist() : null;
    if (saveError) {
      if (saveError !== "unauthorized") setNextRoundError(signupErrorText(saveError));
      return;
    }
    setActing(true);
    const result = await call(signupFormEndpoint(formId), {
      body: { action: "next-round", label: nextRound },
      method: "POST",
    });
    setActing(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setNextRoundError(signupErrorText(result.errorCode));
      return;
    }
    setNextRound(null);
    done(`Начат набор «${nextRound.trim()}». Запись пока закрыта`);
    await load();
  };

  const removeMark = async () => {
    if (!removingMark) return;
    setActing(true);
    const result = await call(signupFormEndpoint(formId, "marks", removingMark.id), {
      method: "DELETE",
    });
    setActing(false);
    if (result.unauthorized) return;
    if (!result.ok) fail(result.errorCode);
    else done(`Отметка «${removingMark.label}» убрана`);
    setRemovingMark(null);
    await load({ keepDraft: true });
  };

  const deleteForm = async () => {
    setActing(true);
    const result = await call(signupFormEndpoint(formId), { method: "DELETE" });
    setActing(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setDeleting(false);
      fail(result.errorCode);
      return;
    }
    done("Форма удалена");
    onDeleted();
  };

  const siteHost = host || "annastrok.com";
  const publicUrl = `https://${siteHost}/signup/${form.slug}`;

  return (
    <Stack $gap={20}>
      <BackLink type="button" onClick={() => leave(onBack)}>
        <ChevronLeft aria-hidden />
        Формы записи
      </BackLink>

      <FormHeader
        dirty={dirty}
        form={form}
        onAnswers={() => leave(onAnswers)}
        onSave={() => void save()}
        round={round}
        saving={saving}
      />

      <EditorGrid>
        <Stack $gap={16} data-area="main">
          <TextsPanel draft={draft} ids={ids} set={set} />

          <AddressPanel
            bindings={data.bindings}
            draft={draft}
            form={form}
            ids={ids}
            set={set}
            siteHost={siteHost}
          />

          <CurrentRoundPanel draft={draft} ids={ids} round={round} set={set} />

          <FormFieldsPanel
            draft={draft}
            form={form}
            set={set}
            setQuestion={setQuestion}
            taking={taking}
          />

          <MarksPanel
            formId={formId}
            load={load}
            marks={form.marks}
            onUnauthorized={onUnauthorized}
            setRemovingMark={setRemovingMark}
          />
        </Stack>

        <Stack $gap={16} data-area="aside">
          <RoundStatusPanel
            dirty={dirty}
            form={form}
            formId={formId}
            load={load}
            onUnauthorized={onUnauthorized}
            opener={opener}
            publicUrl={publicUrl}
            round={round}
            save={save}
            taking={taking}
          />
        </Stack>

        {/* On a narrow screen these come after the settings, not above «Тексты». */}
        <Stack $gap={16} data-area="later">
          {form.publishedAt && round ? (
            <NextRoundPanel
              form={form}
              round={round}
              setNextRound={setNextRound}
              setNextRoundError={setNextRoundError}
              taking={taking}
            />
          ) : null}

          {!form.hasAnswers ? (
            <DangerText type="button" onClick={() => setDeleting(true)}>
              Удалить форму
            </DangerText>
          ) : null}
        </Stack>
      </EditorGrid>

      {/* On a phone «Сохранить» in the header is far up: unsaved edits keep one here. */}
      {dirty ? (
        <StickySave>
          <span>Есть несохранённые изменения</span>
          <AdminButton variant="primary" loading={saving} onClick={() => void save()}>
            Сохранить
          </AdminButton>
        </StickySave>
      ) : null}

      <SignupQuestionDialog
        formId={formId}
        open={question.open}
        question={question.value}
        onClose={() => setQuestion({ open: false, value: question.value })}
        onSaved={() => {
          setQuestion({ open: false, value: null });
          void load({ keepDraft: true });
        }}
        onUnauthorized={onUnauthorized}
      />

      {opener.dialog}

      <NextRoundDialog
        busy={acting || saving}
        ids={ids}
        nextRound={nextRound}
        nextRoundError={nextRoundError}
        onConfirm={() => void startNextRound()}
        round={round}
        setNextRound={setNextRound}
        taking={taking}
      />

      <ConfirmDialog
        busy={acting}
        confirmLabel="Убрать"
        description="Галочки этой отметки пропадут во всех наборах, включая архив."
        onCancel={() => setRemovingMark(null)}
        onConfirm={() => void removeMark()}
        open={removingMark !== null}
        title={removingMark ? `Убрать отметку «${removingMark.label}»?` : ""}
        tone="danger"
      />

      <ConfirmDialog
        busy={acting}
        confirmLabel="Удалить"
        description="На форму ещё никто не ответил. Удаление нельзя отменить."
        onCancel={() => setDeleting(false)}
        onConfirm={() => void deleteForm()}
        open={deleting}
        title={`Удалить форму «${formTitle(form)}»?`}
        tone="danger"
      />

      <ConfirmDialog
        confirmLabel="Уйти без сохранения"
        description="Изменения на этой странице не сохранены."
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          const next = leaving;
          setLeaving(null);
          next?.();
        }}
        open={leaving !== null}
        title="Уйти без сохранения?"
        tone="danger"
      />
    </Stack>
  );
};
