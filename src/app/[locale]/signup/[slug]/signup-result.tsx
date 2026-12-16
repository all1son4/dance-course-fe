"use client";

import type { RefObject } from "react";

import Button from "@/components/common/Button";
import { SUPPORT_TELEGRAM_URL } from "@/constants/links";
import { normalizeSignupInstagram } from "@/lib/signup-forms/submission";

import { FormCard } from "./page.styles";
import type { SignupFormCopy, Values } from "./signup-form.helpers";
import {
  ResultActions,
  ResultBox,
  ResultIcon,
  ResultLink,
  ResultText,
  ResultTitle,
} from "./signup-form.styles";

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5 12.5 10 17 19 7.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ListIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect
      x="5"
      y="4"
      width="14"
      height="16"
      rx="2.5"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path
      d="M8.5 12 11 14.5 15.5 9.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const LockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect
      x="5"
      y="10.5"
      width="14"
      height="9.5"
      rx="2.5"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

/** The «запись закрыта» or «места закончились» card, also rendered by the page. */
export const SignupClosedCard = ({
  backPath,
  copy,
  titleRef,
}: {
  backPath: string;
  copy: SignupFormCopy["closed" | "full"];
  /** Given when the card replaces a sent form: the result then takes the focus. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}) => (
  <FormCard data-signup-result>
    <ResultBox>
      <ResultIcon $tone="muted">
        <LockIcon />
      </ResultIcon>
      <ResultTitle ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
        {copy.title}
      </ResultTitle>
      <ResultText>{copy.text}</ResultText>
      <ResultActions>
        <Button buttonText={copy.back} href={backPath} variant="secondary" size="sm" />
      </ResultActions>
    </ResultBox>
  </FormCard>
);

/**
 * The «ответ принят» or «ответ уже есть» result. The form keeps its own card
 * around it, so the result fills the card the form was in.
 */
export const SignupResult = ({
  backPath,
  copy,
  formTitle,
  status,
  titleRef,
  values,
}: {
  backPath: string;
  copy: SignupFormCopy;
  formTitle: string;
  status: "accepted" | "duplicate";
  titleRef: RefObject<HTMLHeadingElement | null>;
  values: Values;
}) => {
  const firstName = values.fullName.trim().split(/\s+/u)[0] ?? "";
  const instagramShown = `@${normalizeSignupInstagram(values.instagram)}`;
  const isAccepted = status === "accepted";
  return (
    <ResultBox>
      <ResultIcon $tone={isAccepted ? "success" : "info"}>
        {isAccepted ? <CheckIcon /> : <ListIcon />}
      </ResultIcon>
      <ResultTitle ref={titleRef} tabIndex={-1}>
        {isAccepted ? copy.accepted.title : copy.duplicate.title}
      </ResultTitle>
      <ResultText>
        {/* Replacer functions: a «$» in a name is not a pattern. */}
        {(isAccepted ? copy.accepted.text : copy.duplicate.text)
          .replace("{name}", () => firstName)
          .replace("{form}", () => formTitle)
          .replace("{instagram}", () => instagramShown)}
        {isAccepted ? (
          <>
            {" "}
            {/* The handle the admin will write to, with a way out for a typo. */}
            {copy.accepted.fixHandle}{" "}
            <ResultLink
              href={SUPPORT_TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {copy.accepted.contact}
            </ResultLink>
          </>
        ) : null}
      </ResultText>
      <ResultActions>
        {isAccepted ? null : (
          <Button
            buttonText={copy.duplicate.contact}
            href={SUPPORT_TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            variant="secondary"
            size="sm"
          />
        )}
        <Button
          buttonText={isAccepted ? copy.accepted.back : copy.duplicate.back}
          href={backPath}
          variant="secondary"
          size="sm"
        />
      </ResultActions>
    </ResultBox>
  );
};
