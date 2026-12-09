import { css, styled } from "styled-components";

import {
  blackFridayBackdrop,
  blackFridayCardEdge,
  blackFridayHighlight,
  blackFridayLabel,
  blackFridayPill,
  blackFridayStampIn,
} from "@/styles/mixins/blackFriday";
import { metaLabel } from "@/styles/mixins/metaLabel";

import type { InteractiveCardOccasionTheme } from "./InteractiveCard.types";

// Each occasion owns its palette. The card's layout and interactions stay shared.
export const occasionStyles: Record<
  InteractiveCardOccasionTheme,
  ReturnType<typeof css>
> = {
  // The card stays light; a near-black edge and the brand red say "campaign".
  "black-friday": css`
    --card-occasion-accent: var(--brand);

    /* No isolation here: the glass highlight would blend into the photo. */
    ${blackFridayCardEdge}
  `,
};

/* The campaign label over the card photo, in the Black Friday ribbon's look. */
export const OccasionPhotoBadge = styled.span`
  position: absolute;
  top: 20px;
  left: 20px;
  z-index: 1;
  padding: 9px 16px;
  border-radius: var(--radius-pill);
  ${blackFridayPill}
  ${blackFridayLabel}

  display: inline-flex;
  align-items: center;

  & b {
    ${blackFridayHighlight}
  }

  @media (max-width: 550px) {
    top: 16px;
    left: 16px;
  }

  ${blackFridayStampIn}
`;

export const OccasionInlineLabel = styled.span`
  color: var(--card-occasion-accent);
  ${metaLabel}
  line-height: 1.5;
  white-space: nowrap;
`;

/* Black Friday: the card's backdrop texture, under its content. */
export const OccasionBackdrop = styled.span`
  ${blackFridayBackdrop}
  z-index: 0;
  border-radius: inherit;
`;
