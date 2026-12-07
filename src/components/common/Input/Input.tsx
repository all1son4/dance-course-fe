"use client";

import { type FC, useState } from "react";

import Placeholder from "./components/Placeholder";
import { defaultType, defaultVariant, defaultWidth } from "./Input.constants";
import { resolveMaskOptions } from "./Input.mask";
import {
  ErrorMessage,
  ErrorReveal,
  FieldControl,
  FieldPrefix,
  FieldTick,
  HintText,
  InputBox,
  InputWrapper,
  Label,
  MaskedInputField,
  SelectField,
  TextInputField,
} from "./Input.styles";
import { TInput } from "./Input.types";
import { useFieldErrorAnnouncement } from "./useFieldErrorAnnouncement";

export const Input: FC<TInput> = ({
  name,
  type = defaultType,
  onChange,
  onBlur,
  onFocus,
  placeholder = "",
  label = "",
  value,
  width = defaultWidth,
  variant = defaultVariant,
  disabled = false,
  errorMessage = "",
  inputMask = null,
  id,
  selectOptions,
  autoComplete,
  inputMode,
  enterKeyHint,
  hint,
  isComplete = false,
  prefix,
  isHandle = false,
  autoCapitalize,
  maxLength,
}) => {
  const hasError = Boolean(errorMessage);
  // The message stays in the collapsing row while it closes, so the text does
  // not vanish a frame before the space does (adjust-state-on-render).
  const [shownErrorMessage, setShownErrorMessage] = useState(errorMessage);
  if (hasError && shownErrorMessage !== errorMessage) {
    setShownErrorMessage(errorMessage);
  }
  const hasValue = String(value).length > 0;
  const inputId = id ?? name;
  const errorMessageId = hasError ? `${inputId}-error` : undefined;
  const hintId = hint && !hasError ? `${inputId}-hint` : undefined;
  // The row's text is said aloud from here, not by the row itself (announce.ts).
  const errorRowRef = useFieldErrorAnnouncement(errorMessage);
  const isSelect = Boolean(selectOptions?.length);
  const showsTick = isComplete && !hasError;

  const commonFieldProps = {
    // Without a visible label the placeholder is drawn beside the field, so
    // the field itself needs it as its accessible name.
    "aria-label": label ? undefined : placeholder || undefined,
    "aria-describedby": errorMessageId ?? hintId,
    "aria-invalid": hasError || undefined,
    autoComplete,
    disabled,
    id: inputId,
    name,
    onBlur,
    onChange,
    onFocus,
    value,
    $hasError: hasError,
    $hasPrefix: Boolean(prefix),
    $isComplete: showsTick,
    $variant: variant,
  };

  const inputFieldProps = {
    ...commonFieldProps,
    autoCapitalize,
    enterKeyHint,
    inputMode,
    maxLength,
    placeholder: label ? placeholder : undefined,
    type,
    ...(isHandle
      ? { autoCapitalize: "none", autoCorrect: "off", spellCheck: false }
      : {}),
  };

  return (
    <InputBox>
      <InputWrapper $width={width}>
        {label && <Label htmlFor={inputId}>{label}</Label>}
        <FieldControl>
          {prefix ? <FieldPrefix aria-hidden="true">{prefix}</FieldPrefix> : null}
          {isSelect ? (
            <SelectField {...commonFieldProps} $hasValue={hasValue}>
              <option value="" disabled hidden>
                {placeholder || label}
              </option>
              {selectOptions?.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
          ) : inputMask ? (
            <MaskedInputField {...resolveMaskOptions(inputMask)} {...inputFieldProps} />
          ) : (
            <TextInputField {...inputFieldProps} />
          )}
          <FieldTick aria-hidden="true" $isSelect={isSelect} $isVisible={showsTick}>
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.2"
              />
            </svg>
          </FieldTick>
          {/* A sibling of the field: the primary variant hides it on focus. */}
          {!label && !hasValue && placeholder && <Placeholder text={placeholder} />}
        </FieldControl>
      </InputWrapper>
      {hint && !hasError ? <HintText id={hintId}>{hint}</HintText> : null}
      {/* Always in the DOM so the row can open and close smoothly instead of
          shoving the fields below down by a line. The field points at it via
          aria-describedby only while there is an error, so it is read with the
          field. Not a live region: a send that opened several rows at once
          would have them all read out together. */}
      <ErrorReveal $isOpen={hasError}>
        <div>
          <ErrorMessage
            ref={errorRowRef}
            id={`${inputId}-error`}
            aria-hidden={hasError ? undefined : true}
            $isVisible={hasError}
          >
            {hasError ? errorMessage : shownErrorMessage}
          </ErrorMessage>
        </div>
      </ErrorReveal>
    </InputBox>
  );
};

export default Input;
