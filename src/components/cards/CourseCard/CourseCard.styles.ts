import styled, { css } from "styled-components";

import { festiveFrost, festivePanel, festiveRibbon } from "@/styles/mixins/festive";
import { glass, raisedGlassEdge } from "@/styles/mixins/glass";

export const CardContainer = styled.div<{
  $bgColor?: string;
  $surface: "default" | "raised";
}>`
  ${({ $bgColor, $surface }) =>
    $surface === "raised"
      ? css`
          ${glass({
            frost: "static",
            variant: "raised",
            radius: "var(--radius-slab)",
            bgParam: $bgColor,
            hoverEffect: false,
            shadowStrength: 1.5,
          })}
          ${raisedGlassEdge}
        `
      : css`
          ${glass({
            frost: "static",
            variant: "surface",
            radius: "var(--radius-slab)",
            bgParam: $bgColor ?? "rgba(255, 255, 255, 0.4)",
            hoverEffect: false,
          })}
          ${$bgColor && festivePanel}
          ${festiveFrost}
        `}

  min-width: 460px;
  width: 100%;
  padding: 50px 60px;
  box-sizing: border-box;
  display: flex;
  gap: 56px;
  flex-direction: column;
  justify-content: space-between;
  z-index: 20;

  @media (hover: hover) and (pointer: fine) {
    &:hover .courseCardIconBox {
      transform: translateY(-10px);
    }
  }
`;

export const TitleBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0;
`;

export const Title = styled.h3`
  font-weight: 400;
  font-style: normal;
  font-size: var(--text-h3);
  line-height: 1.1;
  letter-spacing: 0;
  margin: 0;
`;

export const Subtitle = styled.p`
  font-weight: var(--weight-text);
  font-style: normal;
  font-size: var(--text-body);
  line-height: 1.5;
  letter-spacing: 0;
  margin: 0;
`;

export const ContentBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 36px;

  @media (max-width: 920px) {
    justify-content: space-between;
    height: 100%;
  }
`;

export const Content = styled.div<{ $gift?: boolean }>`
  display: flex;
  /* The holiday ribbon runs through the gap above the button (ContentBox's 36px). */
  --ribbon-top: calc(100% + 12px);
  ${({ $gift }) => $gift && festiveRibbon}
`;

export const IconBox = styled.div`
  position: absolute;
  top: -42px;
  right: 5px;
  z-index: 25;
  transform: translateY(0);
  transition: transform var(--motion-slow, 320ms) var(--ease-emphasized, ease);

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;
