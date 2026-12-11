import styled from "styled-components";

import { festiveBreathe } from "@/styles/mixins/festive";

type GarlandArt = "back" | "front" | "glow-a" | "glow-b";

const url = (piece: "left" | "right" | "phone", art: GarlandArt) =>
  `url("/images/festive/garland-${piece}-${art}.webp")`;

/*
 * The art is drawn around the pill's ends, so it is placed by them and never scaled:
 * a wide header simply has a longer clear stretch in the middle.
 */
export const Layer = styled.span<{ $art: GarlandArt }>`
  display: none;

  :root[data-festive] & {
    display: block;
    position: absolute;
    top: -30px;
    left: 20px;
    right: 20px;
    z-index: ${({ $art }) => ($art === "back" ? 1 : 3)};
    height: 180px;
    pointer-events: none;
    background:
      ${({ $art }) => url("right", $art)} right top / 560px 180px no-repeat,
      ${({ $art }) => url("left", $art)} left top / 560px 180px no-repeat;
    ${({ $art }) =>
      $art === "glow-a" || $art === "glow-b"
        ? festiveBreathe($art === "glow-a" ? 3400 : 4600)
        : ""}
  }

  /* An open menu comes out of the pill: the whole string steps behind it. */
  :has([aria-expanded="true"]) > && {
    z-index: 1;
  }

  /* At the checkout nothing moves. */
  [data-still] > && {
    animation: none;
  }

  @media (max-width: 1024px) {
    :root[data-festive] & {
      left: 0;
      right: 0;
      background: ${({ $art }) => url("right", $art)} right -10px top / 560px 180px
        no-repeat;
    }
  }

  @media (max-width: 767px) {
    :root[data-festive] & {
      top: -20px;
      height: 130px;
      background: ${({ $art }) => url("phone", $art)} right top / 340px 130px no-repeat;
    }
  }
`;
