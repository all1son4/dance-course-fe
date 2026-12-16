"use client";

import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from "react";

import Input from "@/components/common/Input";
import type { SignupQuestionView } from "@/lib/signup-forms/form-state";
import {
  SIGNUP_LONG_TEXT_MAX,
  SIGNUP_SHORT_TEXT_MAX,
} from "@/lib/signup-forms/submission";

import { ErrorLine } from "./signup-error-line";
import { type SignupFormCopy, type Values, withNote } from "./signup-form.helpers";
import {
  ChoiceFrame,
  ChoiceInput,
  ChoiceMark,
  ChoiceRow,
  FieldBlock,
  GroupLabel,
  Hint,
  QuietMark,
  RingDot,
  TextAreaField,
} from "./signup-form.styles";

/** A large field that fits its text, a draft brought back after a reload included. */
const GrowingTextArea = (props: ComponentProps<typeof TextAreaField>) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + 2}px`;
  }, [props.value]);
  return <TextAreaField ref={ref} {...props} />;
};

/** withNote's note for a group's label, set quiet. */
const groupLabel = (text: string, notes: Array<string | undefined>) => {
  const note = notes.filter(Boolean).join(", ");
  return (
    <>
      {text}
      {note ? <QuietMark>{`\u00a0(${note})`}</QuietMark> : null}
    </>
  );
};

const choiceColumns = (count: number) => (count === 2 || count === 4 ? 2 : 1);

/** A choice question, and the tariff when the link did not bring one. */
export const SignupChoices = ({
  blur,
  chosen,
  fieldMessage,
  id,
  label,
  multiple,
  onPick,
  options,
}: {
  blur: (field: string) => () => void;
  chosen: string[];
  fieldMessage: (field: string) => string;
  id: string;
  label: ReactNode;
  multiple: boolean;
  onPick: (code: string) => void;
  options: Array<{ code: string; label: string }>;
}) => {
  const message = fieldMessage(id);
  return (
    <FieldBlock id={`signup-${id}`} tabIndex={-1}>
      <GroupLabel id={`signup-${id}-label`}>{label}</GroupLabel>
      <ChoiceFrame
        role={multiple ? "group" : "radiogroup"}
        aria-labelledby={`signup-${id}-label`}
        aria-describedby={message ? `signup-${id}-error` : undefined}
        $hasError={Boolean(message)}
        $isAnswered={chosen.length > 0}
        $columns={choiceColumns(options.length)}
      >
        {options.map((option) => (
          <ChoiceRow key={option.code} $columns={choiceColumns(options.length)}>
            <ChoiceInput
              type={multiple ? "checkbox" : "radio"}
              name={`signup-${id}`}
              value={option.code}
              checked={chosen.includes(option.code)}
              onChange={() => onPick(option.code)}
              onBlur={blur(id)}
            />
            <span>{option.label}</span>
            <ChoiceMark $shape={multiple ? "square" : "ring"} aria-hidden="true">
              {multiple ? (
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path
                    d="M2.5 6.2 5 8.6 9.6 3.6"
                    stroke="#fff"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <RingDot />
              )}
            </ChoiceMark>
          </ChoiceRow>
        ))}
      </ChoiceFrame>
      <ErrorLine id={`signup-${id}-error`} message={message} />
    </FieldBlock>
  );
};

/** One of the questions the admin added to the form. */
export const SignupQuestion = ({
  blur,
  copy,
  fieldMessage,
  question,
  setAnswer,
  toggleOption,
  values,
}: {
  blur: (field: string) => () => void;
  copy: SignupFormCopy;
  fieldMessage: (field: string) => string;
  question: SignupQuestionView;
  setAnswer: (questionId: string, value: string | string[]) => void;
  toggleOption: (question: SignupQuestionView, code: string) => void;
  values: Values;
}) => {
  const mark = question.isRequired ? undefined : copy.optional;
  if (question.kind === "single_choice" || question.kind === "multi_choice") {
    const multiple = question.kind === "multi_choice";
    const raw = values.answers[question.id];
    return (
      <SignupChoices
        id={question.id}
        label={groupLabel(question.label, [
          multiple ? copy.severalOptions : undefined,
          mark,
        ])}
        options={question.options}
        multiple={multiple}
        chosen={Array.isArray(raw) ? raw : []}
        onPick={(code) => toggleOption(question, code)}
        blur={blur}
        fieldMessage={fieldMessage}
      />
    );
  }

  const value =
    typeof values.answers[question.id] === "string"
      ? (values.answers[question.id] as string)
      : "";
  const message = fieldMessage(question.id);
  if (question.kind === "short_text") {
    return (
      <Input
        id={`signup-${question.id}`}
        name={`signup-${question.id}`}
        label={withNote(question.label, [mark])}
        placeholder={copy.fields.textPlaceholder}
        value={value}
        maxLength={SIGNUP_SHORT_TEXT_MAX}
        errorMessage={message}
        enterKeyHint="next"
        onChange={(event) => setAnswer(question.id, event.target.value)}
        onBlur={blur(question.id)}
      />
    );
  }

  return (
    <FieldBlock>
      <GroupLabel as="label" htmlFor={`signup-${question.id}`}>
        {groupLabel(question.label, [mark])}
      </GroupLabel>
      <GrowingTextArea
        id={`signup-${question.id}`}
        name={`signup-${question.id}`}
        rows={4}
        maxLength={SIGNUP_LONG_TEXT_MAX}
        placeholder={copy.fields.textPlaceholder}
        value={value}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? `signup-${question.id}-error` : undefined}
        onChange={(event) => setAnswer(question.id, event.target.value)}
        onBlur={blur(question.id)}
        $hasError={Boolean(message)}
        $variant="primary"
      />
      {value.length >= SIGNUP_LONG_TEXT_MAX * 0.8 && !message ? (
        <Hint>
          {value.length} / {SIGNUP_LONG_TEXT_MAX}
        </Hint>
      ) : null}
      <ErrorLine id={`signup-${question.id}-error`} message={message} />
    </FieldBlock>
  );
};
