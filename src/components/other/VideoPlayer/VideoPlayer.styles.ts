import styled, { css } from "styled-components";

import { Ring } from "@/components/common/Spinner/Spinner.styles";
import { glass } from "@/styles/mixins/glass";

type VideoWrapProps = {
  $posterColor?: string;
  $maxWidth: string;
  $width: string;
  $height: string;
  $aspectRatio: string;
  $radius: string;
  $buttonSize: string;
  $iconSize: string;
};

export const CenterButton = styled.button<{ $isPlaying: boolean }>`
  ${glass({
    variant: "control",
    radius: "var(--radius-slab)",
    bgParam: "rgba(255, 255, 255, 0.3)",
    frostPx: 10,
    depth: 45,
  })}

  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 20;

  width: var(--vp-play);
  height: var(--vp-play);
  border: none;

  display: grid;
  place-items: center;

  cursor: pointer;

  /* glass() transitions only background-color/box-shadow on the same tokens;
     the button adds opacity/transform on top, so it restates the whole list
     (as Button.styles.ts does) - a partial list would drop the glass fill's
     easing and snap it while the shadow still eased. */
  transition:
    opacity var(--motion-fast, 160ms) var(--ease-standard, ease),
    transform var(--motion-fast, 160ms) var(--ease-standard, ease),
    background-color var(--motion-base, 220ms) var(--ease-standard, ease),
    box-shadow var(--motion-base, 220ms) var(--ease-standard, ease);

  svg {
    width: var(--vp-play-icon);
    height: var(--vp-play-icon);
  }

  opacity: ${({ $isPlaying }) => ($isPlaying ? 0 : 1)};
  pointer-events: ${({ $isPlaying }) => ($isPlaying ? "none" : "auto")};

  @media (hover: hover) and (pointer: fine) {
    &:hover {
      transform: translate(-50%, -50%) scale(1.03);
    }
  }

  @media (hover: none) and (pointer: coarse) {
    &:active {
      opacity: 0.9;
    }
  }

  /* Focus is no longer thrown away after a click, so the ring has to be
     right: :focus-visible keeps it off for mouse and touch, and while the
     video plays a keyboard-focused button stays in view for its toggle. */
  &:focus-visible {
    opacity: 1;
    pointer-events: auto;
    outline: var(--focus-ring);
    outline-offset: 3px;
  }
`;

/**
 * The site's loading ring (components/common/Spinner) in the play button's
 * place while the media has been asked to play but has not rendered a frame
 * yet. Sized on the ring itself: it declares its own 20px defaults at element
 * level, so variables set on an ancestor would be ignored. Centred with
 * margins rather than a transform - the ring's spin owns `transform`.
 */
export const BufferingRing = styled(Ring)<{ $isVisible: boolean }>`
  --spinner-size: 28px;
  --spinner-stroke: 2px;
  --spinner-dot: 5px;
  --spinner-orbit: 13px;

  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 15;
  margin: calc(var(--spinner-size) / -2) 0 0 calc(var(--spinner-size) / -2);
  color: var(--ink-inverse);
  filter: drop-shadow(0 1px 2px rgba(7, 10, 16, 0.45));
  pointer-events: none;
  opacity: ${({ $isVisible }) => ($isVisible ? 1 : 0)};
  /* One beat of grace before it shows, so a clip that starts at once never
     flashes it; it leaves without delay. */
  transition: opacity var(--motion-fast, 160ms) var(--ease-standard, ease)
    ${({ $isVisible }) => ($isVisible ? "var(--motion-fast, 160ms)" : "0ms")};
`;

export const VideoWrap = styled.div<VideoWrapProps>`
  width: ${({ $width }) => $width};
  /* "auto" leaves the height to the aspect ratio; a percentage fills a taller
     parent instead - Chromium stretches a flex item past its ratio on its own,
     WebKit does not. */
  height: ${({ $height }) => $height};
  max-width: ${({ $maxWidth }) => $maxWidth};
  position: relative;
  margin: 0 auto;
  overflow: hidden;
  border-radius: ${({ $radius }) => $radius};
  aspect-ratio: ${({ $aspectRatio }) => $aspectRatio};
  --vp-button-size: ${({ $buttonSize }) => $buttonSize};
  --vp-icon-size: ${({ $iconSize }) => $iconSize};
  --vp-poster-color: ${({ $posterColor }) => $posterColor ?? "var(--ink)"};

  /* The controls follow the player's own width (owner, 2026-12-10: right on
     any screen), so a phone, a desktop page and full screen each get their
     own scale. Used by the children, where cqw means this box. */
  container-type: inline-size;
  /* The glass play button keeps its own sizes (props, page rules). */
  --vp-play: var(--vp-button-size);
  --vp-play-icon: var(--vp-icon-size);
  --vp-ctrl: clamp(34px, 5cqw, 46px);
  --vp-ctrl-icon: calc(var(--vp-ctrl) * 0.45);
  --vp-ctrl-gap: clamp(6px, 1.1cqw, 12px);
  --vp-time-size: clamp(11px, 1.45cqw, 14px);
  --vp-inset-x: clamp(14px, 5cqw, 56px);
  --vp-inset-y: clamp(10px, 3.4cqw, 32px);

  /* A finger needs a bigger target than a cursor. */
  @media (pointer: coarse) {
    --vp-ctrl: clamp(40px, 6cqw, 48px);
  }

  /* Until the poster arrives the box shows the poster's average colour, not
     the video element's black. Without a colour nothing changes. */
  ${({ $posterColor }) =>
    $posterColor &&
    css`
      &,
      video {
        background-color: var(--vp-poster-color);
      }
    `}

  video {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
    border-radius: ${({ $radius }) => $radius};
  }

  .instagram-fallback {
    width: 100%;
    height: 100%;
    display: block;
    background: var(--vp-poster-color);
    border-radius: ${({ $radius }) => $radius};
  }

  /* Full screen takes the whole player, so its controls come along; the
     picture is shown whole instead of cropped. */
  &:fullscreen {
    width: 100%;
    height: 100%;
    max-width: none;
    aspect-ratio: auto;
    border-radius: 0;
    background: #000;

    video {
      object-fit: contain;
      border-radius: 0;
      background: #000;
    }
  }
`;

export const PosterOverlay = styled.div<{ $src: string; $isVisible: boolean }>`
  position: absolute;
  inset: 0;
  z-index: 5;
  background-image: url(${({ $src }) => $src});
  background-position: center;
  background-size: cover;
  transition: opacity var(--motion-base, 220ms) var(--ease-standard, ease);
  opacity: ${({ $isVisible }) => ($isVisible ? 1 : 0)};
  pointer-events: none;
`;

/* Variant A controls (owner, 2026-12-10). Insets follow the player's own size,
   since pages round the player with an outer box (radius 0 here). */
const controlsInsetX = "var(--vp-inset-x)";
const controlsInsetY = "var(--vp-inset-y)";

const fade = (isVisible: boolean) => css`
  opacity: ${isVisible ? 1 : 0};
  pointer-events: ${isVisible ? "auto" : "none"};
  transition: opacity var(--motion-base, 220ms) var(--ease-standard, ease);
`;

const glassControl = glass({
  variant: "control",
  radius: "var(--radius-slab)",
  bgParam: "rgba(255, 255, 255, 0.3)",
  frostPx: 10,
  depth: 45,
});

/** Keeps white time and buttons readable over a light frame. */
export const ControlsShade = styled.div<{ $isVisible: boolean }>`
  position: absolute;
  inset: auto 0 0;
  height: 40%;
  z-index: 10;
  background: linear-gradient(to top, rgba(7, 10, 16, 0.45), rgba(7, 10, 16, 0));
  ${({ $isVisible }) => fade($isVisible)}
  pointer-events: none;
`;

export const ControlsBar = styled.div<{ $isVisible: boolean }>`
  position: absolute;
  left: ${controlsInsetX};
  right: ${controlsInsetX};
  bottom: ${controlsInsetY};
  z-index: 25;
  display: flex;
  align-items: center;
  gap: var(--vp-ctrl-gap);
  ${({ $isVisible }) => fade($isVisible)}
`;

export const TimeLabel = styled.span`
  flex: none;
  font-size: var(--vp-time-size);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--ink-inverse);
  text-shadow: 0 1px 2px rgba(7, 10, 16, 0.35);
`;

export const ControlButton = styled.button`
  ${glassControl}

  width: var(--vp-ctrl);
  height: var(--vp-ctrl);
  flex: none;
  border: none;
  padding: 0;
  display: grid;
  place-items: center;
  color: var(--ink-inverse);
  cursor: pointer;

  svg {
    width: var(--vp-ctrl-icon);
    height: var(--vp-ctrl-icon);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  &:focus-visible {
    outline: var(--focus-ring);
    outline-offset: 3px;
  }
`;

/* The line sits in the controls row between the time and the buttons, so it is
   never clipped by the page's strong rounding nor covered by the play button
   on a small player. 4px to see, the whole row height to grab. */
export const ProgressTrack = styled.div`
  position: relative;
  flex: 1 1 auto;
  min-width: 48px;
  height: var(--vp-ctrl);

  &::before,
  &::after {
    content: "";
    position: absolute;
    left: 0;
    top: 50%;
    height: 4px;
    margin-top: -2px;
    border-radius: 4px;
    pointer-events: none;
  }

  &::before {
    right: 0;
    background: rgba(255, 255, 255, 0.32);
  }

  &::after {
    width: calc(var(--vp-progress, 0) * 100%);
    background: var(--ink-inverse);
  }

  &:focus-within::before {
    outline: var(--focus-ring);
    outline-offset: 4px;
  }
`;

export const ProgressInput = styled.input`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;

  &:disabled {
    cursor: default;
  }
`;

/** The running time on the poster, before the video starts. */
export const DurationChip = styled.span`
  ${glassControl}

  position: absolute;
  left: ${controlsInsetX};
  bottom: ${controlsInsetY};
  z-index: 20;
  padding: calc(var(--vp-ctrl) * 0.16) calc(var(--vp-ctrl) * 0.32);
  font-size: var(--vp-time-size);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--ink-inverse);
  pointer-events: none;
`;
