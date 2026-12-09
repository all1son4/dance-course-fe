"use client";

import type { ChangeEvent, Dispatch, SetStateAction } from "react";

import EmailSuggestion from "@/components/common/EmailSuggestion";
import Input from "@/components/common/Input";
import type { InputOption } from "@/components/common/Input/Input.types";
import { getEmailSuggestion } from "@/lib/email-suggestion";
import {
  SIGNUP_FULL_NAME_MAX,
  type SignupFormRules,
} from "@/lib/signup-forms/submission";

import { type SignupFormCopy, type Values, withNote } from "./signup-form.helpers";
import { FieldPair } from "./signup-form.styles";

/** Who is signing up: the name, the email, the handles and the country. */
export const SignupContactFields = ({
  blur,
  copy,
  countryOptions,
  fieldMessage,
  focusedField,
  isComplete,
  isShown,
  rules,
  setField,
  setFocusedField,
  setValues,
  values,
}: {
  blur: (field: string) => () => void;
  copy: SignupFormCopy;
  countryOptions: InputOption[];
  fieldMessage: (field: string) => string;
  focusedField: string | null;
  isComplete: (field: keyof Omit<Values, "answers">) => boolean;
  isShown: (field: string) => boolean;
  rules: SignupFormRules;
  setField: (
    field: keyof Omit<Values, "answers">,
  ) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  setFocusedField: Dispatch<SetStateAction<string | null>>;
  setValues: Dispatch<SetStateAction<Values>>;
  values: Values;
}) => {
  const emailSuggestion =
    !isShown("email") &&
    getEmailSuggestion(values.email, { isTyping: focusedField === "email" });

  return (
    <>
      <Input
        id="signup-fullName"
        name="fullName"
        label={copy.fields.fullName.label}
        placeholder={copy.fields.fullName.placeholder}
        value={values.fullName}
        autoComplete="name"
        autoCapitalize="words"
        maxLength={SIGNUP_FULL_NAME_MAX}
        enterKeyHint="next"
        errorMessage={fieldMessage("fullName")}
        isComplete={isComplete("fullName")}
        onChange={setField("fullName")}
        onBlur={blur("fullName")}
      />

      <FieldPair>
        <Input
          id="signup-email"
          name="email"
          type="email"
          label={copy.fields.email.label}
          placeholder={copy.fields.email.placeholder}
          value={values.email}
          autoComplete="email"
          inputMode="email"
          enterKeyHint="next"
          errorMessage={fieldMessage("email")}
          isComplete={isComplete("email")}
          hint={
            emailSuggestion ? (
              <EmailSuggestion
                label={copy.fields.email.suggestion}
                onApply={(suggested) =>
                  setValues((current) => ({ ...current, email: suggested }))
                }
                suggestion={emailSuggestion}
              />
            ) : (
              copy.fields.email.hint
            )
          }
          onChange={setField("email")}
          onFocus={() => setFocusedField("email")}
          onBlur={blur("email")}
        />
        <Input
          id="signup-instagram"
          name="instagram"
          label={copy.fields.instagram.label}
          placeholder={copy.fields.instagram.placeholder}
          prefix="@"
          value={values.instagram.replace(/^@+/u, "")}
          autoComplete="off"
          isHandle
          enterKeyHint="next"
          errorMessage={fieldMessage("instagram")}
          isComplete={isComplete("instagram")}
          onChange={setField("instagram")}
          onBlur={blur("instagram")}
        />
        {rules.asksTelegram ? (
          <Input
            id="signup-telegram"
            name="telegram"
            label={withNote(copy.fields.telegram.label, [copy.optional])}
            placeholder={copy.fields.telegram.placeholder}
            prefix="@"
            value={values.telegram.replace(/^@+/u, "")}
            autoComplete="off"
            isHandle
            enterKeyHint="next"
            errorMessage={fieldMessage("telegram")}
            isComplete={isComplete("telegram")}
            onChange={setField("telegram")}
            onBlur={blur("telegram")}
          />
        ) : null}
        {rules.asksCountry ? (
          <Input
            id="signup-country"
            name="country"
            label={withNote(copy.fields.country.label, [copy.optional])}
            placeholder={copy.fields.country.placeholder}
            value={values.country}
            autoComplete="country"
            selectOptions={countryOptions}
            errorMessage={fieldMessage("country")}
            isComplete={Boolean(values.country)}
            onChange={setField("country")}
            onBlur={blur("country")}
          />
        ) : null}
      </FieldPair>
    </>
  );
};
