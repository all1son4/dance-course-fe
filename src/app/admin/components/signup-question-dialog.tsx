import { Plus, X } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import { useSignupApi } from "../hooks/use-signup-api";
import {
  SIGNUP_LANG_TABS,
  signupErrorText,
  signupFormEndpoint,
  type SignupLang,
  type SignupQuestion,
} from "../lib/signup-forms";
import { DangerText, OptionRows } from "../styles/signup-forms.styles";
import { ConfirmDialog, SheetDialog } from "../ui/feedback";
import { Field, Input, SegmentedChoice, Switch } from "../ui/forms";
import {
  AdminButton,
  Callout,
  FieldNote,
  IconButton,
  Row,
  SegmentedTabs,
  Stack,
} from "../ui/primitives";

/*
 * One of the form's own questions (mockup AdminQuestion): the wording in
 * English with optional Russian and Polish, how people answer (a line or a large
 * field of text; one option or several) and whether it is required. Option codes
 * travel with the options, so an edit never re-points old answers.
 */

type Texts = Record<SignupLang, string>;
type OptionDraft = { code?: string; key: string; labels: Texts };

type Draft = {
  answer: "choice" | "text";
  count: "many" | "one";
  isRequired: boolean;
  label: Texts;
  options: OptionDraft[];
  size: "long" | "short";
};

const emptyTexts = (): Texts => ({ en: "", pl: "", ru: "" });
let optionKey = 0;
const newOption = (): OptionDraft => ({
  key: `new-${(optionKey += 1)}`,
  labels: emptyTexts(),
});

const draftOf = (question: SignupQuestion | null): Draft => {
  if (!question) {
    return {
      answer: "text",
      count: "one",
      isRequired: false,
      label: emptyTexts(),
      options: [newOption(), newOption()],
      size: "short",
    };
  }
  const isChoice = question.kind === "single_choice" || question.kind === "multi_choice";
  return {
    answer: isChoice ? "choice" : "text",
    count: question.kind === "multi_choice" ? "many" : "one",
    isRequired: question.isRequired,
    label: {
      en: question.labelEn,
      pl: question.labelPl ?? "",
      ru: question.labelRu ?? "",
    },
    options: isChoice
      ? (question.options ?? []).map((option) => ({
          code: option.code,
          key: option.code,
          labels: {
            en: option.labels.en,
            pl: option.labels.pl ?? "",
            ru: option.labels.ru ?? "",
          },
        }))
      : [newOption(), newOption()],
    size: question.kind === "long_text" ? "long" : "short",
  };
};

const kindOf = (draft: Draft) =>
  draft.answer === "text"
    ? draft.size === "long"
      ? "long_text"
      : "short_text"
    : draft.count === "many"
      ? "multi_choice"
      : "single_choice";

/** What a save would send, so «changed» ignores the editor's own option keys. */
const meaningOf = (draft: Draft) =>
  JSON.stringify({
    isRequired: draft.isRequired,
    kind: kindOf(draft),
    label: draft.label,
    options:
      draft.answer === "choice"
        ? draft.options.map((option) => [option.code ?? null, option.labels])
        : null,
  });

export const SignupQuestionDialog = ({
  formId,
  onClose,
  onSaved,
  onUnauthorized,
  open,
  question,
}: {
  formId: string;
  onClose: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
  open: boolean;
  /** Null adds a new question. */
  question: SignupQuestion | null;
}) => {
  const { call, done } = useSignupApi(onUnauthorized);
  const ids = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(question));
  const [lang, setLang] = useState<SignupLang>("en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(draftOf(question));
    setLang("en");
    setError("");
  }, [open, question]);

  const baseline = useMemo(() => meaningOf(draftOf(question)), [question]);
  const dirty = meaningOf(draft) !== baseline;

  const update = (patch: Partial<Draft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const setOption = (key: string, value: string) =>
    update({
      options: draft.options.map((option) =>
        option.key === key
          ? { ...option, labels: { ...option.labels, [lang]: value } }
          : option,
      ),
    });

  const save = async () => {
    setBusy(true);
    setError("");
    const body = {
      isRequired: draft.isRequired,
      kind: kindOf(draft),
      labelEn: draft.label.en,
      labelPl: draft.label.pl,
      labelRu: draft.label.ru,
      options:
        draft.answer === "choice"
          ? draft.options.map((option) => ({ code: option.code, labels: option.labels }))
          : null,
    };
    const result = await call(
      question
        ? signupFormEndpoint(formId, "questions", question.id)
        : signupFormEndpoint(formId, "questions"),
      { body, method: question ? "PATCH" : "POST" },
    );
    setBusy(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setError(signupErrorText(result.errorCode));
      return;
    }
    done(question ? "Вопрос сохранён" : "Вопрос добавлен");
    onSaved();
  };

  const remove = async () => {
    if (!question) return;
    setBusy(true);
    const result = await call(signupFormEndpoint(formId, "questions", question.id), {
      method: "DELETE",
    });
    setBusy(false);
    setConfirmDelete(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setError(signupErrorText(result.errorCode));
      return;
    }
    done("Вопрос убран");
    onSaved();
  };

  const shownLabel = draft.label[lang] || draft.label.en || "Текст вопроса";
  // The same notes, in the same order, as the public form writes them.
  const notes = [
    draft.answer === "choice" && draft.count === "many" ? "можно несколько" : "",
    draft.isRequired ? "" : "по желанию",
  ].filter(Boolean);
  const note = notes.length ? ` (${notes.join(", ")})` : "";

  // The confirmation is a sibling, not a child: Escape in it must not reach the
  // sheet's own cancel and close the question as well.
  return (
    <>
      <SheetDialog
        busy={busy}
        dirty={dirty}
        open={open}
        onClose={onClose}
        title={question ? "Вопрос" : "Новый вопрос"}
        footer={
          <AdminButton variant="primary" loading={busy} onClick={() => void save()}>
            Сохранить
          </AdminButton>
        }
      >
        <Stack $gap={16}>
          <SegmentedTabs
            items={SIGNUP_LANG_TABS}
            label="Язык текста"
            onChange={setLang}
            value={lang}
          />
          <Field
            htmlFor={`${ids}-label`}
            label="Текст вопроса"
            hint={
              lang === "en"
                ? undefined
                : "Если оставить пустым, на этом языке покажется английский текст."
            }
          >
            <Input
              id={`${ids}-label`}
              value={draft.label[lang]}
              maxLength={300}
              onChange={(event) =>
                update({ label: { ...draft.label, [lang]: event.target.value } })
              }
            />
          </Field>

          <Field label="Как отвечают">
            <SegmentedChoice
              label="Как отвечают"
              name={`${ids}-answer`}
              onChange={(answer) => update({ answer })}
              options={[
                { label: "Текстом", value: "text" },
                { label: "Выбором", value: "choice" },
              ]}
              value={draft.answer}
            />
          </Field>

          {draft.answer === "text" ? (
            <Field
              label="Сколько текста ждём"
              hint={
                draft.size === "short"
                  ? "Одна строка: город, пара слов. До 200 знаков."
                  : "Большое поле, растёт вместе с текстом. До 1000 знаков."
              }
            >
              <SegmentedChoice
                label="Сколько текста ждём"
                name={`${ids}-size`}
                onChange={(size) => update({ size })}
                options={[
                  { label: "Одна строка", value: "short" },
                  { label: "Большое поле", value: "long" },
                ]}
                value={draft.size}
              />
            </Field>
          ) : (
            <>
              <Field label="Сколько можно выбрать">
                <SegmentedChoice
                  label="Сколько можно выбрать"
                  name={`${ids}-count`}
                  onChange={(count) => update({ count })}
                  options={[
                    { label: "Один вариант", value: "one" },
                    { label: "Несколько", value: "many" },
                  ]}
                  value={draft.count}
                />
              </Field>
              <Field
                label="Варианты"
                hint="Переводы вариантов во вкладках «Русский» и «Polski». В ответах варианты видны по-русски, даже если человек выбирал по-польски."
              >
                <OptionRows>
                  {draft.options.map((option, index) => (
                    <div key={option.key}>
                      <Input
                        aria-label={`Вариант ${index + 1}`}
                        value={option.labels[lang]}
                        placeholder={lang === "en" ? "" : option.labels.en}
                        maxLength={120}
                        onChange={(event) => setOption(option.key, event.target.value)}
                      />
                      <IconButton
                        type="button"
                        aria-label={`Убрать вариант ${index + 1}`}
                        disabled={draft.options.length <= 1}
                        onClick={() =>
                          update({
                            options: draft.options.filter(
                              (candidate) => candidate.key !== option.key,
                            ),
                          })
                        }
                      >
                        <X aria-hidden />
                      </IconButton>
                    </div>
                  ))}
                  <AdminButton
                    size="sm"
                    icon={<Plus aria-hidden />}
                    disabled={draft.options.length >= 30}
                    onClick={() => update({ options: [...draft.options, newOption()] })}
                    style={{ justifySelf: "start" }}
                  >
                    Вариант
                  </AdminButton>
                </OptionRows>
              </Field>
            </>
          )}

          <Row $justify="space-between" $wrap={false}>
            <span style={{ fontWeight: 600 }}>Обязательный вопрос</span>
            <Switch
              checked={draft.isRequired}
              label="Обязательный вопрос"
              onChange={(isRequired) => update({ isRequired })}
            />
          </Row>

          <Callout tone="neutral" title="В анкете">
            {shownLabel}
            {note}
          </Callout>

          <FieldNote>
            Если на вопрос уже отвечали, прежние ответы сохранят старую формулировку.
          </FieldNote>

          {error ? <Callout tone="danger">{error}</Callout> : null}

          {question ? (
            <DangerText
              type="button"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Удалить вопрос
            </DangerText>
          ) : null}
        </Stack>
      </SheetDialog>

      <ConfirmDialog
        busy={busy}
        confirmLabel="Удалить"
        description="Вопрос пропадёт из анкеты. Ответы, которые на него уже дали, останутся в таблице."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
        open={confirmDelete}
        title="Удалить вопрос?"
        tone="danger"
      />
    </>
  );
};
