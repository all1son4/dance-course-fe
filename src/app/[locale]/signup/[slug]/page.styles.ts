import styled, { css } from "styled-components";

import { glass } from "@/styles/mixins/glass";

/* Where the section starts on a desktop, under the fixed header. The hero stays
   right there while the form scrolls, so its own height can be the screen's. */
const DESKTOP_TOP = "200px";
const DESKTOP_BOTTOM_AIR = "32px";

/* The checkout's frame: same width, margins and breakpoints, so a sign-up reads
   as part of the site, with the form's own hero on the left instead of an order. */
export const SignupSection = styled.section`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 600px);
  align-items: stretch;
  gap: 40px;
  width: 100%;
  max-width: 1240px;
  margin: ${DESKTOP_TOP} auto 100px;
  box-sizing: border-box;

  @media (max-width: 1024px) {
    gap: 24px;
    padding: 0 20px;
  }

  @media (max-width: 920px) {
    grid-template-columns: minmax(0, 1fr);
    margin: 130px auto 80px;
  }

  @media (max-width: 767px) {
    gap: 20px;
    padding: 0 var(--page-gutter);
    margin: 100px auto 60px;
  }

  /* A result (accepted, already answered, closed) fits one phone screen: on a
     single column the photo and its plate step aside for it. */
  @media (max-width: 920px) {
    &:has([data-signup-result]) [data-signup-stage] {
      display: none;
    }
  }
`;

/* On a desktop the title, the photo and its plate fill the screen and stand still
   beside the taller form, so the plate never drops below the fold. Being sticky
   inside the section, the hero leaves with it and never covers the footer. */
export const HeroColumn = styled.div<{ $hasPhoto: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;

  @media (min-width: 921px) {
    position: sticky;
    /* A ribbon above the page, when there is one, pushes the section down. */
    top: calc(${DESKTOP_TOP} + var(--ribbon-space));
    align-self: start;

    ${({ $hasPhoto }) =>
      $hasPhoto
        ? css`
            /* At least the screen; a long description makes it taller rather
               than spilling over the footer. */
            min-height: max(
              520px,
              calc(100svh - ${DESKTOP_TOP} - var(--ribbon-space) - ${DESKTOP_BOTTOM_AIR})
            );
          `
        : ""}
  }
`;

export const SignupTitle = styled.h1`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-display);
  font-weight: 400;
  line-height: 1.1;
  letter-spacing: 0;
  overflow-wrap: anywhere;

  @media (max-width: 767px) {
    font-size: var(--text-display-sm);
  }
`;

/* The bound page's hero photo is the background; everything that is not an input
   lies on it, on a frosted plate that keeps the text readable on any picture. */
export const PhotoStage = styled.div<{ $hasPhoto: boolean }>`
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-width: 0;
  border-radius: var(--radius-panel);
  overflow: hidden;

  ${({ $hasPhoto }) =>
    $hasPhoto
      ? css`
          flex: 1 1 auto;
          /* Never shorter than the plate: a long description pushes the
             column down rather than being cut off. */
          min-height: auto;
          padding: 16px;
          background: rgba(72, 72, 72, 0.12);
          box-shadow: 0 10px 30px rgba(7, 10, 16, 0.1);

          @media (max-width: 920px) {
            min-height: 470px;
          }

          @media (max-width: 767px) {
            min-height: 280px;
            padding: 10px;
            border-radius: 32px;
          }
        `
      : ""}
`;

/* The heroes are portraits with feathered, transparent edges. Wherever the stage
   is large the whole figure, heels included, stands above the plate, enlarged
   from its feet so the empty air above the head leaves the frame; on a phone the
   photo spans the stage's width and shows the face and the upper body. */
export const StagePhoto = styled.img`
  flex: 1 1 0;
  width: 100%;
  min-height: 160px;
  object-fit: contain;
  object-position: center bottom;
  transform: scale(1.25);
  transform-origin: center bottom;

  @media (max-width: 767px) {
    position: absolute;
    top: 0;
    left: 0;
    height: auto;
    min-height: 0;
    transform: translateY(-14%);
  }
`;

export const InfoPlate = styled.div<{ $onPhoto: boolean }>`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
  padding: 24px 26px;
  border-radius: 30px;

  ${({ $onPhoto }) =>
    $onPhoto
      ? css`
          background: linear-gradient(
            rgba(255, 255, 255, 0.76),
            rgba(255, 255, 255, 0.64)
          );
          -webkit-backdrop-filter: blur(14px);
          backdrop-filter: blur(14px);
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.8),
            0 8px 24px rgba(7, 10, 16, 0.1);

          /* A phone's photo is as wide as the stage, so the waist sits at a
             share of that width: a long description grows the stage downwards
             rather than covering the face. */
          @media (max-width: 767px) {
            margin-top: 42%;
          }
        `
      : glass({ frost: "static", radius: "30px", hoverEffect: false })}

  @media (max-width: 767px) {
    gap: 10px;
    padding: 18px;
    border-radius: var(--radius-tile);
  }
`;

export const PlateDescription = styled.p`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-body-sm);
  font-weight: var(--weight-text);
  line-height: 1.6;
  white-space: pre-line;
  overflow-wrap: anywhere;
`;

export const FactRow = styled.dl`
  display: flex;
  flex-wrap: wrap;
  gap: 12px 36px;
  margin: 2px 0 0;
  padding-top: 12px;
  border-top: 1px solid rgba(72, 72, 72, 0.16);

  @media (max-width: 767px) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    padding-top: 10px;
  }

  /* With no description above, there is nothing to divide from. */
  &:first-child {
    margin: 0;
    padding-top: 0;
    border-top: 0;
  }
`;

export const Fact = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

export const FactLabel = styled.dt`
  color: var(--ink-muted);
  font-size: var(--text-caption);
  font-weight: 400;
  line-height: 1.35;
`;

export const FactNote = styled.dd`
  margin: 0;
  color: var(--ink-muted);
  font-size: var(--text-caption);
  line-height: 1.35;
`;

export const FactValue = styled.dd`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-lead);
  line-height: 1.3;

  @media (max-width: 767px) {
    font-size: 18px;
  }
`;

/* The checkout's personal-data card. */
export const FormCard = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
  box-sizing: border-box;
  padding: 40px;

  ${glass({
    frost: "static",
    radius: "var(--radius-card)",
    hoverEffect: false,
  })}

  @media (max-width: 767px) {
    gap: 22px;
    padding: 28px 18px;
    --glass-radius: var(--radius-panel);
  }

  @media (max-width: 767px) {
    &[data-signup-result] {
      padding: 22px 18px;
    }
  }
`;

export const FormCardTitle = styled.h2`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-card);
  font-weight: 400;
  line-height: 1.2;
`;

/* The admin's preview only: says nothing will be sent. */
export const PreviewNote = styled.p`
  margin: -12px 0 0;
  color: var(--ink-muted);
  font-size: var(--text-caption);
  line-height: 1.4;
`;
