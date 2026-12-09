import { Pencil, Plus, X } from "lucide-react";
import { useState } from "react";

import { useSignupApi } from "../hooks/use-signup-api";
import { type Draft, questionMeta } from "../lib/signup-form-editor";
import {
  markTone,
  PAID_TONE,
  QUESTION_KIND_LABELS,
  signupFormEndpoint,
  type SignupFormFull,
  type SignupMark,
  type SignupQuestion,
} from "../lib/signup-forms";
import {
  Chips,
  FieldChip,
  InlineRow,
  QuestionList,
  SwitchRow,
} from "../styles/signup-forms.styles";
import { Input, Switch } from "../ui/forms";
import {
  AdminButton,
  Badge,
  FieldNote,
  IconButton,
  Meta,
  Panel,
  Stack,
} from "../ui/primitives";

/*
 * What a form asks and how its answers are marked: «Поля формы» with the form's
 * own questions, and «Отметки в таблице ответов». Questions and marks save on
 * their own, the Telegram/country switches go with «Сохранить».
 */

type SetQuestion = (question: { open: boolean; value: SignupQuestion | null }) => void;

export const FormFieldsPanel = ({
  draft,
  form,
  set,
  setQuestion,
  taking,
}: {
  draft: Draft;
  form: SignupFormFull;
  set: (patch: Partial<Draft>) => void;
  setQuestion: SetQuestion;
  taking: boolean;
}) => (
  <Panel
    title="Поля формы"
    description={taking ? "Менять можно, пока запись закрыта." : undefined}
  >
    <Stack $gap={14}>
      <Chips aria-label="Всегда в анкете">
        <FieldChip>Имя</FieldChip>
        <FieldChip>Email</FieldChip>
        <FieldChip>Instagram</FieldChip>
        <FieldChip>Согласие с политикой</FieldChip>
        {form.binding.kind === "product" ? (
          <FieldChip>Тариф из карточки</FieldChip>
        ) : null}
      </Chips>
      <div>
        <SwitchRow>
          <span>
            Ник в Telegram
            <small>По желанию человека</small>
          </span>
          <Switch
            checked={draft.asksTelegram}
            disabled={taking}
            label="Спрашивать ник в Telegram"
            onChange={(asksTelegram) => set({ asksTelegram })}
          />
        </SwitchRow>
        <SwitchRow>
          <span>
            Страна
            <small>По желанию человека</small>
          </span>
          <Switch
            checked={draft.asksCountry}
            disabled={taking}
            label="Спрашивать страну"
            onChange={(asksCountry) => set({ asksCountry })}
          />
        </SwitchRow>
      </div>

      <div>
        <Meta style={{ fontWeight: 600, color: "var(--a-ink)" }}>Свои вопросы</Meta>
        {form.questions.length ? (
          <QuestionList>
            {form.questions.map((item) => (
              <QuestionRow
                key={item.id}
                item={item}
                setQuestion={setQuestion}
                taking={taking}
              />
            ))}
          </QuestionList>
        ) : (
          <FieldNote>Своих вопросов пока нет.</FieldNote>
        )}
      </div>
      <AdminButton
        icon={<Plus aria-hidden />}
        disabled={taking}
        onClick={() => setQuestion({ open: true, value: null })}
        style={{ justifySelf: "start" }}
      >
        Добавить вопрос
      </AdminButton>
    </Stack>
  </Panel>
);

const QuestionRow = ({
  item,
  setQuestion,
  taking,
}: {
  item: SignupQuestion;
  setQuestion: SetQuestion;
  taking: boolean;
}) => (
  <li>
    <span data-kind>{QUESTION_KIND_LABELS[item.kind]}</span>
    <span>
      <strong>
        {item.labelRu || item.labelEn}
        {item.isRequired ? <Badge $tone="neutral">обязательный</Badge> : null}
      </strong>
      <small>{questionMeta(item)}</small>
    </span>
    <IconButton
      type="button"
      aria-label={`Изменить вопрос «${item.labelRu || item.labelEn}»`}
      disabled={taking}
      onClick={() => setQuestion({ open: true, value: item })}
    >
      <Pencil aria-hidden />
    </IconButton>
  </li>
);

export const MarksPanel = ({
  formId,
  load,
  marks,
  onUnauthorized,
  setRemovingMark,
}: {
  formId: string;
  load: (options: { keepDraft: boolean }) => Promise<void>;
  marks: SignupMark[];
  onUnauthorized: () => void;
  setRemovingMark: (mark: SignupMark) => void;
}) => {
  const { call, fail } = useSignupApi(onUnauthorized);
  const [markLabel, setMarkLabel] = useState("");
  const [addingMark, setAddingMark] = useState(false);

  const addMark = async () => {
    if (!markLabel.trim() || addingMark) return;
    setAddingMark(true);
    const result = await call(signupFormEndpoint(formId, "marks"), {
      body: { label: markLabel },
      method: "POST",
    });
    setAddingMark(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      fail(result.errorCode);
      return;
    }
    setMarkLabel("");
    await load({ keepDraft: true });
  };

  return (
    <Panel
      title="Отметки в таблице ответов"
      description="Только для таблицы: на сайте их не видно. Строка с отметкой подсвечивается её цветом. «Оплачено» есть всегда и ставится само, когда человек покупает на сайте."
    >
      <Stack $gap={12}>
        <Chips>
          <FieldChip $fill={PAID_TONE.fill} $ink={PAID_TONE.ink}>
            Оплачено
          </FieldChip>
          {marks.map((mark) => (
            <FieldChip
              key={mark.id}
              $fill={markTone(mark).fill}
              $ink={markTone(mark).ink}
            >
              {mark.label}
              <button
                type="button"
                aria-label={`Убрать отметку «${mark.label}»`}
                onClick={() => setRemovingMark(mark)}
              >
                <X aria-hidden />
              </button>
            </FieldChip>
          ))}
        </Chips>
        <InlineRow>
          <Input
            aria-label="Новая отметка"
            placeholder="Например, «Связалась»"
            value={markLabel}
            maxLength={40}
            onChange={(event) => setMarkLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void addMark();
              }
            }}
          />
          <AdminButton
            icon={<Plus aria-hidden />}
            loading={addingMark}
            disabled={!markLabel.trim()}
            onClick={() => void addMark()}
          >
            Отметка
          </AdminButton>
        </InlineRow>
      </Stack>
    </Panel>
  );
};
