import styled from "styled-components";

import ToggleSwitch from "@/components/common/ToggleSwitch";
import { Link } from "@/i18n/navigation";
import { glass } from "@/styles/mixins/glass";

export const BannerViewport = styled.div`
  position: fixed;
  right: 20px;
  bottom: 20px;
  width: min(540px, calc(100vw - 40px));
  z-index: var(--z-banner);
  pointer-events: none;

  @media (max-width: 767px) {
    left: 12px;
    right: 12px;
    width: auto;
    bottom: 12px;
  }
`;

export const BannerCard = styled.div`
  ${glass({
    variant: "dialog",
    radius: "var(--radius-card)",
    /* Text-heavy panel that can land over anything (photos, the birthday
       popup), so it carries a denser fill and a restrained saturation lift -
       a vivid backdrop must not bleed through into the copy. */
    bgParam: "rgba(255, 255, 255, 0.9)",
    frostPx: 16,
    saturatePercent: 135,
    hoverEffect: false,
  })}
  padding: 40px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  pointer-events: auto;

  @media (max-width: 767px) {
    --glass-radius: var(--radius-panel);
    padding: 20px;
    padding-bottom: calc(20px + env(safe-area-inset-bottom));
    max-height: calc(
      100vh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)
    );
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -ms-overflow-style: none;

    @supports (height: 100dvh) {
      max-height: calc(
        100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)
      );
    }

    &::-webkit-scrollbar {
      width: 0;
      height: 0;
      display: none;
    }
  }
`;

export const BannerIntro = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

export const BannerTitle = styled.h2`
  margin: 0;
  color: var(--ink);
  font-weight: 600;
  font-size: var(--text-lead);
  line-height: 1.2;
`;

export const BannerDescription = styled.p`
  margin: 0;
  color: var(--ink-muted);
  font-weight: 400;
  font-size: var(--text-meta);
  line-height: 1.45;
`;

export const BannerHint = styled.p`
  margin: 0;
  color: var(--ink-muted);
  font-weight: 500;
  font-size: var(--text-caption);
  line-height: 1.4;
`;

export const BannerLink = styled(Link)`
  color: var(--ink-muted);
  text-decoration: underline;
  text-underline-offset: 2px;
  transition: color var(--motion-base, 220ms) var(--ease-standard, ease);

  @media (hover: hover) and (pointer: fine) {
    &:hover {
      color: var(--brand);
    }
  }
`;

export const BannerActions = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;

  @media (max-width: 767px) {
    grid-template-columns: minmax(0, 1fr) auto;

    & > div:nth-child(1) {
      grid-column: 1 / -1;
    }

    & > div:nth-child(2) {
      grid-column: 1 / 2;
      width: 100%;
    }

    & > div:nth-child(3) {
      grid-column: 2 / 3;
      width: auto;
      justify-self: end;
    }
  }
`;

export const ActionButtonWrap = styled.div`
  width: auto;
  max-width: 100%;
  min-width: 0;

  @media (max-width: 767px) {
    width: 100%;
    min-width: 0;
  }
`;

export const SettingsIconButton = styled.button`
  ${glass({
    frost: "static",
    variant: "control",
    radius: "var(--radius-pill)",
    bgParam: "rgba(255, 255, 255, 0.2)",
  })}
  border: none;
  appearance: none;
  width: 52px;
  height: 52px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    transform var(--motion-fast, 160ms) var(--ease-standard, ease),
    border-color var(--motion-base, 220ms) var(--ease-standard, ease),
    background-color var(--motion-base, 220ms) var(--ease-standard, ease),
    color var(--motion-base, 220ms) var(--ease-standard, ease);

  @media (hover: hover) and (pointer: fine) {
    &:hover {
      color: var(--brand);
    }
  }

  /* Press feedback on touch only; desktop has no :active state by design. */
  @media (hover: none) and (pointer: coarse) {
    &:active {
      transform: scale(0.96);
    }
  }

  &:focus-visible {
    outline: var(--focus-ring);
    outline-offset: 3px;
  }
`;

export const InlineSettings = styled.div<{ $isOpen?: boolean }>`
  display: grid;
  grid-template-rows: ${({ $isOpen }) => ($isOpen ? "1fr" : "0fr")};
  transition:
    grid-template-rows var(--motion-base, 220ms) var(--ease-emphasized, ease),
    padding-top var(--motion-base, 220ms) var(--ease-emphasized, ease);
  /* The settle pause is for the entrance; a collapse has nothing to build. */
  transition-delay: ${({ $isOpen }) => ($isOpen ? "var(--motion-settle, 40ms)" : "0ms")};
  min-height: 0;
  overflow: clip;
  pointer-events: ${({ $isOpen }) => ($isOpen ? "auto" : "none")};
  contain: layout;

  & > * {
    min-height: 0;
  }
`;

export const InlineSettingsContent = styled.div<{ $isOpen?: boolean }>`
  flex-direction: column;
  display: flex;
  gap: 14px;
  opacity: ${({ $isOpen }) => ($isOpen ? 1 : 0)};
  transform: translateY(${({ $isOpen }) => ($isOpen ? "0px" : "-8px")});
  transition:
    opacity var(--motion-base, 220ms) var(--ease-standard, ease),
    transform var(--motion-base, 220ms) var(--ease-emphasized, ease);
  transition-delay: ${({ $isOpen }) => ($isOpen ? "var(--motion-settle, 40ms)" : "0ms")};
  will-change: opacity, transform;

  @media (max-width: 767px) {
    max-height: min(42vh, 320px);
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    -ms-overflow-style: none;

    @supports (height: 100dvh) {
      max-height: min(42dvh, 320px);
    }

    &::-webkit-scrollbar {
      width: 0;
      height: 0;
      display: none;
    }
  }
`;

export const Categories = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

export const CategoryCard = styled.div`
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.74);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.42);

  padding: 14px;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  position: relative;
`;

export const CategoryInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;

  @media (max-width: 767px) {
    gap: 12px;
  }
`;

export const CategoryTitle = styled.p`
  margin: 0;
  color: var(--ink);
  font-weight: 600;
  font-size: var(--text-small);
  line-height: 1.25;
`;

export const CategoryDescription = styled.p`
  margin: 0;
  color: var(--ink-muted);
  font-weight: 400;
  font-size: var(--text-caption);
  line-height: 1.4;
`;

export const StaticTag = styled.span`
  color: var(--ink-muted);
  font-weight: 500;
  font-size: var(--text-caption);
  line-height: 1.2;
  white-space: nowrap;
  position: absolute;
  right: 14px;
  top: 14px;
`;

export const CategoryToggle = styled(ToggleSwitch)`
  @media (max-width: 767px) {
    position: absolute;
    right: 14px;
    top: 14px;
  }
`;
