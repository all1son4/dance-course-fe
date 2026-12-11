import styled from "styled-components";

import { festiveBreathe } from "@/styles/mixins/festive";

type TreeArt = "base" | "glow-a" | "glow-b";

export const Layer = styled.span<{ $art: TreeArt }>`
  display: none;

  :root[data-festive] & {
    --tree-scale: 1;
    display: block;
    /* Over the white slab above the footer. */
    z-index: 16;
    position: absolute;
    right: 100px;
    /* The presents stand 10px above the picture's bottom. */
    bottom: calc(100% - 10px * var(--tree-scale));
    width: calc(250px * var(--tree-scale));
    height: calc(170px * var(--tree-scale));
    pointer-events: none;
    background: ${({ $art }) => `url("/images/festive/tree-${$art}.webp")`} center / 100%
      no-repeat;
    ${({ $art }) => ($art === "base" ? "" : festiveBreathe($art === "glow-a" ? 3800 : 5200))}
  }

  @media (max-width: 880px) {
    :root[data-festive] & {
      --tree-scale: 0.6;
      right: 30px;
    }
  }
`;
