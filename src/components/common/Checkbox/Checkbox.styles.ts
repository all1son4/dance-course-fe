import styled from "styled-components";

import { hitArea } from "@/styles/mixins/hitArea";
import { gridRowReveal } from "@/styles/mixins/motion";

type MarkStyleProps = {
  $hasError: boolean;
};

export const CheckboxWrapper = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
`;

export const Container = styled.div`
  position: relative;
  display: flex;
  width: 100%;
`;

export const InputField = styled.input`
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
`;

export const Mark = styled.span<MarkStyleProps>`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  position: relative;
  width: 21px;
  height: 21px;
  margin-top: 2px;
  /* The box is the obvious thing to aim at; its 44px halo sits inside the
     label, so a tap on it toggles like a tap on the text. */
  ${hitArea()}
  box-sizing: border-box;
  background: transparent;
  border: 1px solid
    ${({ $hasError }) => ($hasError ? "var(--danger)" : "rgba(125, 125, 125, 1)")};
  border-radius: 6px;
  transition:
    border-color var(--motion-base, 220ms) var(--ease-standard, ease),
    background-color var(--motion-base, 220ms) var(--ease-standard, ease);

  & svg {
    margin-left: 1px;
    opacity: 0;
    transform: scale(0.6);
    transition:
      opacity var(--motion-fast, 160ms) var(--ease-standard, ease),
      transform var(--motion-base, 220ms) var(--ease-emphasized, ease);
  }

  & svg path {
    fill: rgba(255, 255, 255, 1);
  }
`;

/* The state rules below name the input and the box by their components, not
   by tag: when Mark went from div to span, "+ div" stopped matching and the
   tick, fill, hover, focus ring and error border all vanished silently. */
export const Label = styled.label`
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  cursor: pointer;
  user-select: none;
  transition: opacity var(--motion-base, 220ms) var(--ease-standard, ease);

  & > ${InputField}:checked + ${Mark} {
    border-color: var(--ink);
    background: var(--ink);
  }

  & > ${InputField}:checked + ${Mark} svg {
    opacity: 1;
    transform: scale(1);
  }

  &:has(input:disabled) {
    cursor: not-allowed;
    opacity: var(--opacity-disabled);
  }

  @media (hover: hover) and (pointer: fine) {
    &:hover > ${InputField}:not(:checked):not(:disabled) + ${Mark} {
      border-color: var(--ink);
    }
  }

  & > ${InputField}:focus-visible + ${Mark} {
    border-color: var(--ink);
    outline: var(--focus-ring);
    outline-offset: 3px;
  }

  & > ${InputField}[aria-invalid="true"]:not(:checked) + ${Mark} {
    border-color: var(--danger);
  }
`;

export const PlaceholderText = styled.span`
  display: inline-block;
  color: var(--ink-muted);
  font-weight: 400;
  font-style: normal;
  font-size: var(--text-meta);
  line-height: 1.2;
  letter-spacing: 0;
  position: relative;
  z-index: 2;
`;

export const ErrorReveal = styled.div<{ $isOpen: boolean }>`
  ${({ $isOpen }) => gridRowReveal($isOpen)}
`;

export const ErrorMessage = styled.p<{ $isVisible: boolean }>`
  margin: 6px 0 0 31px;
  color: var(--danger);
  font-weight: 500;
  font-size: var(--text-caption);
  line-height: 1.35;
  opacity: ${({ $isVisible }) => ($isVisible ? 1 : 0)};
  transition: opacity var(--motion-base, 220ms) var(--ease-standard, ease);
`;
