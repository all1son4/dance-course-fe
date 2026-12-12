import { css, keyframes } from "styled-components";

/*
 * The winter holiday look, shared by everything that carries it. All of it hangs on
 * `data-festive` on <html> (see lib/festive.ts): no mark, no styles. Nothing here
 * takes part in the layout, so turning it on or off moves nothing.
 */

/* A light out of focus: an even disc with a feathered edge. */
const softLight = (x: string, y: string, radius: number, rgb: string, alpha: number) =>
  `radial-gradient(circle ${radius}px at ${x} ${y},
    rgba(${rgb}, ${alpha}) 0,
    rgba(${rgb}, ${(alpha * 0.82).toFixed(3)}) 46%,
    rgba(${rgb}, ${(alpha * 0.36).toFixed(3)}) 72%,
    rgba(${rgb}, 0) 100%)`;

const AMBER = "255, 224, 172";
const IVORY = "255, 240, 214";

const lightsWide = [
  softLight("61%", "118px", 74, AMBER, 0.36),
  softLight("73%", "196px", 96, AMBER, 0.46),
  softLight("79.5%", "304px", 40, IVORY, 0.44),
  softLight("85%", "246px", 58, IVORY, 0.5),
  softLight("94.5%", "138px", 142, AMBER, 0.42),
  softLight("99%", "350px", 104, IVORY, 0.32),
].join(", ");

const lightsPhone = [
  softLight("61%", "96px", 30, IVORY, 0.4),
  softLight("73%", "152px", 46, AMBER, 0.46),
  softLight("82%", "216px", 22, IVORY, 0.44),
  softLight("90%", "112px", 64, AMBER, 0.44),
  softLight("97%", "272px", 50, IVORY, 0.34),
].join(", ");

/**
 * Lights out of focus behind the figure on the home photo (z-index 20). The box runs
 * to the screen's edge so no light is cut off.
 */
export const festiveLights = css`
  :root[data-festive] &::after {
    content: "";
    position: absolute;
    inset: 0 calc(50% - 50vw) 0 0;
    z-index: 19;
    pointer-events: none;
    background: ${lightsWide};
  }

  @media (max-width: 767px) {
    :root[data-festive] &::after {
      background: ${lightsPhone};
    }
  }
`;

/**
 * A large white slab as milky glass: the page's own gradient showing through, far
 * lighter. Painted opaque, so two slabs that meet show no seam.
 */
export const festiveSlab = css`
  :root[data-festive] & {
    background-image: linear-gradient(90deg, #fcfbfb 27.02%, #ebe8e6 85.72%);
  }
`;

/** A cool grey glass panel on such a slab, warmed to match it. */
export const festivePanel = css`
  :root[data-festive] & {
    background-color: rgba(168, 160, 154, 0.18);
  }
`;

const breathe = keyframes`
  from {
    opacity: 1;
  }

  to {
    opacity: 0.15;
  }
`;

/** The slow pulse of the small lights; two layers of them run out of step. */
export const festiveBreathe = (milliseconds: number) => css`
  animation: ${breathe} ${milliseconds}ms ease-in-out infinite alternate;
`;

const RIBBON_ENDS =
  "linear-gradient(90deg, transparent, #000 32px, #000 calc(100% - 32px), transparent)";

/**
 * The mark on what can be bought right now: a narrow satin ribbon in the card's glass,
 * knotted near its right end, where the card has a hairline divider (or a gap). Drawn
 * by the host's own pseudo-elements along a line `--ribbon-top` below its top edge;
 * the host keeps its size, so nothing moves. Never on a photo: a dark band across a
 * portrait reads as a mourning ribbon.
 */
export const festiveRibbon = css`
  :root[data-festive] & {
    position: relative;
  }

  :root[data-festive] &::before,
  :root[data-festive] &::after {
    content: "";
    position: absolute;
    pointer-events: none;
  }

  /* Flat satin: woven edges, and the light catching it unevenly along the length. */
  :root[data-festive] &::before {
    top: calc(var(--ribbon-top, 0px) - 2.5px);
    left: 0;
    right: 0;
    height: 5px;
    background:
      linear-gradient(
        90deg,
        rgba(255, 214, 210, 0) 0,
        rgba(255, 214, 210, 0.18) 22%,
        rgba(255, 214, 210, 0) 31%,
        rgba(255, 214, 210, 0.1) 58%,
        rgba(255, 214, 210, 0.3) 63%,
        rgba(255, 214, 210, 0) 70%
      ),
      linear-gradient(
        180deg,
        #4e070b 0,
        #a8444a 14%,
        #8f1c22 26%,
        #7d1218 62%,
        #7d1218 86%,
        #4e070b 100%
      );
    box-shadow: 0 1px 2px rgba(40, 6, 8, 0.24);
    /* No cut ends: the ribbon fades into the glass at both sides. */
    -webkit-mask-image: ${RIBBON_ENDS};
    mask-image: ${RIBBON_ENDS};
  }

  /* The knot and its two uneven tails. */
  :root[data-festive] &::after {
    top: calc(var(--ribbon-top, 0px) - 7px);
    right: 38px;
    width: 34px;
    height: 32px;
    background: url("/images/festive/ribbon-knot.svg") no-repeat;
  }
`;

/* Fine white grain, as breath on a cold window. */
const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' seed='7' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1.6 -.55'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23g)'/%3E%3C/svg%3E")`;

/* Solid along all four edges, gone a frost-width inside. */
const FROST_EDGES = ["90deg", "180deg"]
  .map(
    (
      angle,
    ) => `linear-gradient(${angle}, #000, rgba(0, 0, 0, 0.28) calc(var(--frost-width) * 0.4),
      transparent var(--frost-width) calc(100% - var(--frost-width)),
      rgba(0, 0, 0, 0.28) calc(100% - var(--frost-width) * 0.4), #000)`,
  )
  .join(", ");

/**
 * A frosted rim on a glass card, in the glass's own inner face (`::after`). It thaws
 * under the mouse; a touch screen has no hover, so there it simply stays. Not for the
 * white cards: white frost does not show there.
 */
export const festiveFrost = css`
  :root[data-festive] &::after {
    --frost-width: 38px;
    inset: 0;
    opacity: 1;
    background: ${GRAIN}, rgba(255, 255, 255, 0.62);
    -webkit-mask-image: ${FROST_EDGES};
    mask-image: ${FROST_EDGES};
    transition: opacity 900ms var(--ease-standard);
  }

  @media (max-width: 550px) {
    :root[data-festive] &::after {
      --frost-width: 19px;
    }
  }

  @media (hover: hover) and (pointer: fine) {
    :root[data-festive] &:hover::after {
      opacity: 0;
    }
  }
`;
