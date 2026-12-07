import styled, { keyframes } from "styled-components";

import {
  type InputFieldStyleProps,
  inputFieldStyles,
} from "@/components/common/Input/Input.styles";
import { gridRowReveal } from "@/styles/mixins/motion";

export const FormFields = styled.form`
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 22px;
  min-width: 0;
`;

/* Email and Instagram side by side when the card is wide enough, one column on a phone. */
export const FieldPair = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 22px;

  @container (min-width: 460px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 22px 16px;
  }
`;

/* The label of a group, worded like the checkout's field labels. */
export const GroupLabel = styled.span`
  display: block;
  margin: 0 0 4px;
  color: var(--ink-muted);
  font-size: var(--text-body);
  font-weight: 300;
  line-height: 1.5;
`;

/* The bracketed note reads exactly like the one in a field's label. */
export const QuietMark = styled.span`
  color: inherit;
`;

export const FieldBlock = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;

  &:focus {
    outline: none;
  }
`;

/* Options are rows inside one frame drawn like a field; a ring takes one answer,
   a square several. The mark is the site's checkbox black. */
export const ChoiceFrame = styled.div<{
  $columns: number;
  $hasError: boolean;
  $isAnswered: boolean;
}>`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  border-radius: var(--radius-control);
  /* Answered reads like a completed field: the same calm green border. */
  border: 1px solid
    ${({ $hasError, $isAnswered }) =>
      $hasError
        ? "var(--danger)"
        : $isAnswered
          ? "rgba(24, 112, 58, 0.5)"
          : "rgba(72, 72, 72, 0.6)"};
  overflow: hidden;
  transition: border-color var(--motion-base, 220ms) var(--ease-standard, ease);

  @container (min-width: 460px) {
    grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  }
`;

export const ChoiceRow = styled.label<{ $columns: number }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 54px;
  padding: 12px 18px 12px 20px;
  box-sizing: border-box;
  border-top: 1px solid rgba(72, 72, 72, 0.18);
  color: var(--ink);
  font-size: var(--text-body);
  font-weight: 300;
  line-height: 1.35;
  cursor: pointer;
  transition: background-color var(--motion-base, 220ms) var(--ease-standard, ease);

  &:first-child {
    border-top: 0;
  }

  @container (min-width: 460px) {
    ${({ $columns }) =>
      $columns === 2
        ? `
      &:nth-child(2) { border-top: 0; }
      &:nth-child(even) { border-left: 1px solid rgba(72, 72, 72, 0.18); }
    `
        : ""}
  }

  @media (hover: hover) and (pointer: fine) {
    &:hover {
      background: rgba(255, 255, 255, 0.22);
    }
  }

  &:has(input:checked) {
    background: rgba(255, 255, 255, 0.4);
  }

  &:has(input:focus-visible) {
    outline: var(--focus-ring);
    outline-offset: -3px;
  }
`;

export const ChoiceInput = styled.input`
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
`;

export const ChoiceMark = styled.span<{ $shape: "ring" | "square" }>`
  flex: 0 0 21px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
  box-sizing: border-box;
  border: 1px solid rgba(125, 125, 125, 1);
  border-radius: ${({ $shape }) => ($shape === "ring" ? "50%" : "6px")};
  transition:
    background-color var(--motion-base, 220ms) var(--ease-standard, ease),
    border-color var(--motion-base, 220ms) var(--ease-standard, ease);

  & > * {
    opacity: 0;
    transform: scale(0.6);
    transition:
      opacity var(--motion-base, 220ms) var(--ease-standard, ease),
      transform var(--motion-base, 220ms) var(--ease-emphasized, ease);
  }

  label:hover > & {
    border-color: var(--ink);
  }

  /* The chosen option takes the green of the field tick. */
  label:has(input:checked) > & {
    border-color: var(--success);
    background: ${({ $shape }) => ($shape === "ring" ? "transparent" : "var(--success)")};
  }

  label:has(input:checked) > & > * {
    opacity: 1;
    transform: scale(1);
  }
`;

export const RingDot = styled.span`
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--success);
`;

export const TextAreaField = styled.textarea<InputFieldStyleProps>`
  ${inputFieldStyles}
  display: block;
  min-height: 124px;
  resize: none;
  overflow: hidden;
`;

export const ErrorReveal = styled.div<{ $isOpen: boolean }>`
  ${({ $isOpen }) => gridRowReveal($isOpen)}
`;

export const ErrorText = styled.p<{ $isVisible: boolean }>`
  margin: 6px 0 0 2px;
  color: var(--danger);
  font-size: var(--text-caption);
  font-weight: 500;
  line-height: 1.35;
  opacity: ${({ $isVisible }) => ($isVisible ? 1 : 0)};
  transition: opacity var(--motion-base, 220ms) var(--ease-standard, ease);
`;

export const Hint = styled.p`
  margin: 6px 0 0 2px;
  color: var(--ink-subtle);
  font-size: var(--text-caption);
  font-weight: 400;
  line-height: 1.35;
`;

export const SubmitRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;

  @container (min-width: 460px) {
    align-items: flex-start;
  }
`;

/* The honeypot: off-screen, out of the tab order and hidden from assistive tech. */
export const TrapField = styled.div`
  position: absolute;
  left: -10000px;
  width: 1px;
  height: 1px;
  overflow: hidden;
`;

const pop = keyframes`
  from { opacity: 0; transform: scale(0.7); }
  to { opacity: 1; transform: scale(1); }
`;

const rise = keyframes`
  from { opacity: 0; transform: translate3d(0, 10px, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
`;

export const ResultBox = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 36px 0 12px;
  text-align: center;

  /* On a phone the whole result fits one screen, the tallest one too. */
  @media (max-width: 767px) {
    gap: 12px;
    padding: 0;
  }

  @media (max-width: 359px) {
    gap: 8px;
  }

  @media (prefers-reduced-motion: no-preference) {
    & > * {
      animation: ${rise} 420ms var(--ease-standard, ease) both;
    }
  }
`;

export const ResultIcon = styled.span<{ $tone: "success" | "info" | "muted" }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 96px;
  height: 96px;
  border-radius: 50%;
  color: ${({ $tone }) => ($tone === "success" ? "var(--success)" : "var(--ink-muted)")};
  background: ${({ $tone }) =>
    $tone === "success" ? "rgba(24, 112, 58, 0.1)" : "rgba(72, 72, 72, 0.08)"};

  @media (prefers-reduced-motion: no-preference) {
    animation: ${pop} 480ms cubic-bezier(0.34, 1.4, 0.64, 1) both !important;
  }

  & svg {
    width: 44px;
    height: 44px;
  }

  @media (max-width: 767px) {
    width: 56px;
    height: 56px;

    & svg {
      width: 28px;
      height: 28px;
    }
  }

  /* The smallest phones (320 × 568): the longest result, in English, still fits. */
  @media (max-width: 359px) {
    width: 48px;
    height: 48px;

    & svg {
      width: 24px;
      height: 24px;
    }
  }
`;

export const ResultTitle = styled.h2`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-card);
  font-weight: 400;
  line-height: 1.2;

  /* It takes the focus only to be read out, never to be typed into. */
  &:focus {
    outline: none;
  }
`;

export const ResultText = styled.p`
  margin: 0;
  max-width: 440px;
  color: var(--ink-muted);
  font-size: var(--text-body-sm);
  font-weight: var(--weight-text);
  line-height: 1.55;

  @media (max-width: 767px) {
    line-height: 1.45;
  }
`;

export const ResultLink = styled.a`
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 3px;
  white-space: nowrap;
`;

export const NoScriptNote = styled.p`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-body-sm);
`;

export const SubmitContact = styled.a`
  color: var(--ink);
  font-size: var(--text-body-sm);
  text-decoration: underline;
  text-underline-offset: 3px;
`;

export const ResultActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 6px;

  @media (max-width: 767px) {
    gap: 8px;
    margin-top: 2px;
  }
`;
