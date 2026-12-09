import { ChevronLeft, Table2 } from "lucide-react";

import {
  formTitle,
  phaseLabel,
  phaseTone,
  type SignupFormFull,
} from "../lib/signup-forms";
import {
  BackLink,
  CountPill,
  EditorHeader,
  ToneButton,
} from "../styles/signup-forms.styles";
import { AdminButton, Badge, Callout, Row, Stack } from "../ui/primitives";

/* The top of a form's card, and the screen in its place when the form does not load. */

export const FormHeader = ({
  dirty,
  form,
  onAnswers,
  onSave,
  round,
  saving,
}: {
  dirty: boolean;
  form: SignupFormFull;
  onAnswers: () => void;
  onSave: () => void;
  round: SignupFormFull["round"];
  saving: boolean;
}) => (
  <EditorHeader>
    <div>
      <h1>{formTitle(form)}</h1>
      <Badge $tone={phaseTone(form.phase)}>{phaseLabel(form.phase, round)}</Badge>
    </div>
    <Row>
      {form.publishedAt ? (
        <ToneButton $tone="accent" icon={<Table2 aria-hidden />} onClick={onAnswers}>
          Ответы
          {round?.answers ? <CountPill>{round.answers}</CountPill> : null}
        </ToneButton>
      ) : null}
      <AdminButton variant="primary" loading={saving} disabled={!dirty} onClick={onSave}>
        Сохранить
      </AdminButton>
    </Row>
  </EditorHeader>
);

export const LoadFailed = ({
  onBack,
  onRetry,
}: {
  onBack: () => void;
  onRetry: () => void;
}) => (
  <Stack $gap={16}>
    <BackLink type="button" onClick={onBack}>
      <ChevronLeft aria-hidden />
      Формы записи
    </BackLink>
    <Callout tone="danger" title="Не удалось загрузить форму">
      Сайт или интернет не ответил вовремя.
    </Callout>
    <AdminButton style={{ justifySelf: "start" }} onClick={onRetry}>
      Повторить
    </AdminButton>
  </Stack>
);
