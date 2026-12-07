import styled from "styled-components";

import { hitArea } from "@/styles/mixins/hitArea";

export const Root = styled.label`
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: 30px;
  cursor: pointer;
  /* Painted 30px tall; taps land on a 44px halo. */
  ${hitArea()}

  &:has(input:disabled) {
    cursor: not-allowed;
  }
`;

export const Input = styled.input`
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
`;

export const Track = styled.span`
  position: relative;
  width: 44px;
  height: 26px;
  /* Off must still read as a control: the edge is the input border's grey
     (3.1:1); the old .14 edge on a .08 fill sat at 1.4:1. */
  border: 1px solid rgba(72, 72, 72, 0.6);
  border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, 0.08);
  transition:
    background-color var(--motion-base, 220ms) var(--ease-standard, ease),
    border-color var(--motion-base, 220ms) var(--ease-standard, ease),
    opacity var(--motion-base, 220ms) var(--ease-standard, ease);

  &::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 20px;
    height: 20px;
    border-radius: var(--radius-pill);
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
    transition: transform var(--motion-base, 220ms) var(--ease-standard, ease);
  }

  ${Input}:checked + & {
    border-color: var(--brand);
    background: var(--brand);
  }

  ${Input}:checked + &::after {
    transform: translateX(18px);
  }

  ${Input}:focus-visible + & {
    outline: var(--focus-ring);
    outline-offset: 2px;
  }

  ${Input}:disabled + & {
    opacity: var(--opacity-disabled);
  }
`;
