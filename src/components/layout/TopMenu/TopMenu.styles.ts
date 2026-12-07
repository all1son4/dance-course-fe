import styled from "styled-components";

import { Link } from "@/i18n/navigation";
import { hitArea } from "@/styles/mixins/hitArea";

export const Nav = styled.nav`
  display: flex;
  align-items: center;
  gap: 40px;
  justify-content: center;
  color: var(--ink);

  @media (max-width: 1024px) {
    gap: 20px;
  }

  @media (max-width: 767px) {
    flex-direction: column;
    align-items: flex-start;
  }
`;

export const NavLink = styled(Link)<{ $selected: boolean }>`
  font-size: var(--text-body-sm);
  text-decoration: none;
  padding: 6px 0;
  display: inline-flex;
  align-items: center;
  position: relative;
  /* 39px tall in the phone menu, ~29px in the desktop pill: the halo makes
     both 44px without moving anything (siblings are 20px+ apart). */
  ${hitArea()}

  box-sizing: border-box;
  font-weight: 500;
  font-style: normal;
  font-size: var(--text-small);

  line-height: 1.1;
  letter-spacing: 0;

  transition: color var(--motion-base, 220ms) var(--ease-standard, ease);

  ${({ $selected }) =>
    $selected &&
    `
    color: var(--brand);
    /* A second cue besides colour (WCAG 1.4.1); no underline by design. */
    font-weight: 600;
  `}

  @media (hover: hover) and (pointer: fine) {
    &:hover {
      text-decoration: none;
      color: var(--brand);
    }
  }

  &:focus-visible {
    outline: var(--focus-ring);
    outline-offset: 3px;
    border-radius: 8px;
    text-decoration: none;
    color: var(--brand);
  }

  @media (max-width: 767px) {
    padding: 10px 0;
    font-size: 17px;
    min-height: 32px;
  }
`;
