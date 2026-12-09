import { Eye, Lock, LockOpen, RotateCw } from "lucide-react";
import { useState } from "react";

import { useSignupApi } from "../hooks/use-signup-api";
import { formatDayMonthTime } from "../lib/admin.utils";
import {
  answersLeaveText,
  openSignupPreview,
  PHASE_WORDS,
  seatsText,
  signupFormEndpoint,
  type SignupFormFull,
} from "../lib/signup-forms";
import { ToneButton } from "../styles/signup-forms.styles";
import { CopyField } from "../ui/copy";
import { ConfirmDialog } from "../ui/feedback";
import { Fact, FactGrid, Field, Input } from "../ui/forms";
import {
  AdminButton,
  Callout,
  FieldNote,
  Meta,
  Panel,
  Row,
  Stack,
} from "../ui/primitives";

/*
 * The round on a form's card: «Запись» with its state and the open/close button,
 * «Новый набор» and the window that starts it. `ids` is the card's own useId.
 */

type Round = SignupFormFull["round"];

export const RoundStatusPanel = ({
  dirty,
  form,
  formId,
  load,
  onUnauthorized,
  opener,
  publicUrl,
  round,
  save,
  taking,
}: {
  dirty: boolean;
  form: SignupFormFull;
  formId: string;
  load: () => Promise<void>;
  onUnauthorized: () => void;
  opener: { busy: boolean; open: () => Promise<void> };
  publicUrl: string;
  round: Round;
  save: () => Promise<boolean>;
  taking: boolean;
}) => {
  const { call, done, fail } = useSignupApi(onUnauthorized);
  /** The round button that is waiting, through its save-first step as well. */
  const [roundAction, setRoundAction] = useState<"close" | "open" | null>(null);

  /** Round actions apply to the saved form: unsaved edits are saved first. */
  const savedFirst = async () => (dirty ? save() : true);

  const close = async () => {
    setRoundAction("close");
    if (await savedFirst()) {
      const result = await call(signupFormEndpoint(formId), {
        body: { action: "close" },
        method: "POST",
      });
      if (result.ok) {
        done("Запись закрыта");
        await load();
      } else if (!result.unauthorized) {
        fail(result.errorCode);
      }
    }
    setRoundAction(null);
  };

  const openRound = async () => {
    setRoundAction("open");
    if (await savedFirst()) await opener.open();
    setRoundAction(null);
  };

  return (
    <Panel title="Запись">
      <Stack $gap={14}>
        <FactGrid>
          <Fact label="Сейчас" value={PHASE_WORDS[form.phase]} />
          <Fact label="Оплачено" value={round ? seatsText(round) : "0"} />
          <Fact label="Записались" value={round?.answers ?? 0} />
          <Fact
            label={
              form.phase === "ended"
                ? "Закрылась"
                : taking
                  ? "Закроется"
                  : "Дата закрытия"
            }
            value={round?.closesAt ? formatDayMonthTime(round.closesAt) : "бессрочно"}
          />
        </FactGrid>
        {form.phase === "full" ? (
          <Callout tone="warning">
            Все места оплачены: новые ответы не принимаются. Подними лимит в «Текущем
            наборе», чтобы продолжить.
          </Callout>
        ) : form.phase === "ended" ? (
          <Callout tone="neutral">
            Дата закрытия прошла: ответы не принимаются. Чтобы продолжить, поставь новую
            дату в «Текущем наборе» и открой запись.
          </Callout>
        ) : null}
        {form.publishedAt ? <CopyField label="Ссылка" value={publicUrl} /> : null}
        <Row>
          {taking ? (
            <ToneButton
              $tone="warning"
              icon={<Lock aria-hidden />}
              loading={roundAction === "close"}
              onClick={() => void close()}
            >
              Закрыть запись
            </ToneButton>
          ) : (
            <ToneButton
              $tone="success"
              icon={<LockOpen aria-hidden />}
              loading={roundAction === "open" || opener.busy}
              onClick={() => void openRound()}
            >
              Открыть запись
            </ToneButton>
          )}
          <AdminButton
            icon={<Eye aria-hidden />}
            onClick={() => openSignupPreview(formId)}
          >
            Предпросмотр
          </AdminButton>
        </Row>
        {/* Its place is kept, so the panel does not jump on the first keystroke. */}
        <FieldNote
          aria-hidden={!dirty}
          style={{ visibility: dirty ? "visible" : "hidden" }}
        >
          Есть несохранённые изменения: кнопка записи сначала сохранит их, а предпросмотр
          покажет сохранённую версию.
        </FieldNote>
      </Stack>
    </Panel>
  );
};

export const NextRoundPanel = ({
  form,
  round,
  setNextRound,
  setNextRoundError,
  taking,
}: {
  form: SignupFormFull;
  round: NonNullable<Round>;
  setNextRound: (label: string) => void;
  setNextRoundError: (error: string) => void;
  taking: boolean;
}) => (
  <Panel title="Новый набор">
    <Stack $gap={12}>
      <Meta>
        Адрес и вопросы остаются.{" "}
        {round.answers
          ? answersLeaveText(round.answers, round.label)
          : `Набор «${round.label}» уйдёт в архив`}
        , счёт мест и проверка повторов начнутся заново.{" "}
        {taking ? "Текущая запись закроется, а новый" : "Новый"} набор начнётся закрытым:
        поставь дату и открой запись.
      </Meta>
      <ToneButton
        $tone="info"
        icon={<RotateCw aria-hidden />}
        onClick={() => {
          setNextRoundError("");
          setNextRound(form.nextRoundLabel);
        }}
        style={{ justifySelf: "start" }}
      >
        Начать набор «{form.nextRoundLabel}»…
      </ToneButton>
    </Stack>
  </Panel>
);

export const NextRoundDialog = ({
  busy,
  ids,
  nextRound,
  nextRoundError,
  onConfirm,
  round,
  setNextRound,
  taking,
}: {
  busy: boolean;
  ids: string;
  nextRound: string | null;
  nextRoundError: string;
  onConfirm: () => void;
  round: Round;
  setNextRound: (label: string | null) => void;
  taking: boolean;
}) => (
  <ConfirmDialog
    busy={busy}
    confirmDisabled={!nextRound?.trim()}
    confirmLabel="Начать набор"
    description={
      round
        ? `${taking ? "Запись сейчас открыта и закроется. " : ""}Ответы набора «${round.label}» уйдут в архив формы и останутся в «Ответах». Лимит мест сохранится, дату закрытия нужно будет поставить заново.`
        : undefined
    }
    onCancel={() => setNextRound(null)}
    onConfirm={onConfirm}
    open={nextRound !== null}
    title="Новый набор"
  >
    <Field htmlFor={`${ids}-next`} label="Название набора">
      <Input
        id={`${ids}-next`}
        value={nextRound ?? ""}
        maxLength={40}
        onChange={(event) => setNextRound(event.target.value)}
      />
    </Field>
    {nextRoundError ? <Callout tone="danger">{nextRoundError}</Callout> : null}
  </ConfirmDialog>
);
