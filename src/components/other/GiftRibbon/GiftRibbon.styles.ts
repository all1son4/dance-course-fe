import styled from "styled-components";

export const Clip = styled.span`
  display: none;

  :root[data-festive] & {
    display: block;
    position: absolute;
    inset: 0;
    /* Above the video player's own layers on the tutorial cards. */
    z-index: 31;
    overflow: hidden;
    border-radius: inherit;
    pointer-events: none;
  }
`;

/* The square corner the ribbon crosses from edge to edge. */
export const Ribbon = styled.span`
  position: absolute;
  top: 0;
  left: 0;
  width: 120px;
  aspect-ratio: 1;

  /* Smaller there, so it stays clear of a two-line title on a card's photo. */
  @media (max-width: 880px) {
    width: 96px;
  }

  @media (max-width: 550px) {
    width: 76px;
  }

  &::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: 170%;
    height: 16px;
    transform: translate(-50%, -50%) rotate(-45deg);
    /* Flat satin: a woven edge on both sides and a soft sheen along the length. */
    background:
      linear-gradient(
        90deg,
        rgba(255, 220, 210, 0) 24%,
        rgba(255, 220, 210, 0.22) 46%,
        rgba(255, 220, 210, 0.04) 58%,
        rgba(255, 220, 210, 0) 70%
      ),
      linear-gradient(
        180deg,
        #6b0003 0 1px,
        #a5383c 1px 2px,
        #86060a 2px,
        #7c0002 50%,
        #760002 calc(100% - 2px),
        #983034 calc(100% - 2px) calc(100% - 1px),
        #560002 calc(100% - 1px)
      );
    box-shadow:
      0 3px 8px rgba(24, 4, 4, 0.26),
      0 1px 2px rgba(24, 4, 4, 0.22);
  }
`;
