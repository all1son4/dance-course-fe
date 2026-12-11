import Image from "next/image";
import styled from "styled-components";

import { SectionTitleBase } from "@/components/common/SectionTitle/SectionTitle.styles";
import { visuallyHidden } from "@/styles/mixins/a11y";
import { festiveLights, festiveSlab } from "@/styles/mixins/festive";
import { glass } from "@/styles/mixins/glass";
import { hitArea } from "@/styles/mixins/hitArea";

export const IntroduceSection = styled.section`
  position: relative;
  width: 100%;
  min-height: 900px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 25px;

  @media (max-width: 1440px) {
    min-height: 770px;
    padding: 0 20px;
  }

  @media (max-width: 1240px) {
    min-height: 750px;
    padding: 0 20px 0 30px;
  }

  @media (max-width: 920px) {
    padding: 10px 20px 0;
    min-height: 600px;
  }

  @media (max-width: 767px) {
    min-height: unset;
    flex-direction: column-reverse;
    padding: 8px 20px 60px;
  }

  ${festiveLights}
`;

export const AbsolutePageImage = styled.div`
  position: absolute;
  top: 0;
  left: 34%;
  z-index: 20;

  & img {
    object-fit: contain;
  }

  @media (max-width: 1440px) {
    left: 32%;
    top: unset;
    bottom: 20px;
    width: 50%;
    height: auto;
  }

  @media (max-width: 1240px) {
    display: none;
  }
`;

export const AbsolutePageLogo = styled.div`
  position: relative;
  z-index: 25;

  & .hero-mobile-bg {
    display: none;
  }

  @media (max-width: 1240px) {
    display: flex;
    flex-direction: column-reverse;
    & .hero-mobile-bg {
      position: relative;
      display: flex;
      height: 750px;
      max-width: 550px;
      object-fit: contain;
    }

    & .hero-brand-logo {
      display: none;
    }
  }

  @media (max-width: 1110px) {
    & .hero-mobile-bg {
      position: relative;
      max-width: 480px;
    }
  }

  @media (max-width: 920px) {
    & .hero-mobile-bg {
      height: 600px;
      max-width: 420px;
    }
  }

  @media (max-width: 767px) {
    & .hero-mobile-bg {
      height: auto;
      max-width: 65%;
      margin: 0 auto;
    }
  }

  @media (max-width: 680px) {
    & .hero-mobile-bg {
      max-width: 80%;
    }
  }

  /* Phones: the photo comes first (column-reverse), so it is capped to keep
     the Online/Offline buttons on the first screen. */
  @media (max-width: 450px) {
    & .hero-mobile-bg {
      max-width: 100%;
      max-height: 50svh;
      /* The shorter photo would tuck the head under the header pill. */
      margin-top: 20px;
    }
  }
`;

export const MainTextBox = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  z-index: 25;
  max-width: 450px;

  @media (max-width: 920px) {
    max-width: 300px;
  }

  @media (max-width: 767px) {
    max-width: 100%;
  }
`;

/* The H1 says what the page is about: the big "Frame Up" stays the visual,
   the bold line under it finishes the sentence ("Frame Up Strip with Anna
   Strok - online and in Warsaw"). Both parts keep their own look. */
export const MainHeading = styled.h1`
  margin: 0 0 5px;
  font: inherit;
`;

export const MainTitle = styled.span`
  display: block;
  font-weight: 400;
  font-style: normal;
  font-size: 90px;
  line-height: 1.3;
  letter-spacing: 0;
  margin: 0 0 20px 0;
  color: var(--ink);

  @media (max-width: 920px) {
    font-size: var(--text-display-md);
  }

  @media (max-width: 767px) {
    font-size: var(--text-display-sm);
  }
`;

export const DescriptionBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 0;
  margin: 0 0 40px 0;
  box-sizing: border-box;

  @media (max-width: 920px) {
    margin: 0 0 20px 0;
  }
`;

export const MainTitleHidden = styled.span`
  ${visuallyHidden}
`;

/* The slogan under the big "Frame Up". */
export const MainTitleDetail = styled.p`
  display: block;
  /* Wraps on phones; even lines instead of a lone last word. */
  text-wrap: balance;
  font-weight: 600;
  font-size: var(--text-body);
  line-height: 1.3;
  letter-spacing: 0;
  margin: 0;
  color: var(--ink);
`;

export const DescriptionText = styled.p`
  font-weight: var(--weight-text);
  font-size: var(--text-body);
  line-height: 1.5;
  letter-spacing: 0;
  margin: 0;
  color: var(--ink);
  padding: 0;
`;

export const InteractiveBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
`;

export const InteractiveHint = styled.p`
  font-weight: var(--weight-text);
  font-size: var(--text-body);
  line-height: 1.5;
  letter-spacing: 0;
  margin: 0;
  color: var(--ink);
  padding: 0;
`;

export const ButtonsBox = styled.div`
  display: flex;
  gap: 20px;

  @media (max-width: 450px) {
    flex-direction: column;
    gap: 15px;
  }
`;

export const AboutMeSection = styled.section`
  display: flex;
  justify-content: space-between;
  padding: 100px;
  background: var(--surface);
  border-radius: var(--radius-slab);
  gap: 20px;

  @media (max-width: 1100px) {
    padding: 50px;
  }

  @media (max-width: 880px) {
    padding: 40px 20px;
    flex-direction: column;
    border-radius: var(--radius-panel);
    gap: 40px;
  }

  ${festiveSlab}
`;

export const AboutMeTextBox = styled.div`
  display: flex;
  flex-direction: column;
  max-width: 505px;
  align-items: flex-start;

  @media (max-width: 1240px) {
    max-width: 420px;
  }

  @media (max-width: 1110px) {
    max-width: 340px;
  }

  @media (max-width: 880px) {
    max-width: 100%;
  }
`;

export const AboutMeTitle = styled.h2`
  font-weight: 400;
  font-style: normal;
  font-size: var(--text-display);
  line-height: 1.1;
  letter-spacing: 0;
  margin: 0 0 40px 0;
  color: var(--ink);

  @media (max-width: 880px) {
    font-size: var(--text-section);
    margin: 0 0 30px 0;
  }
`;

export const AboutMeParagraphs = styled.div`
  display: flex;
  flex-direction: column;
  margin: 40px 0 30px 0;

  @media (max-width: 880px) {
    margin: 30px 0;
  }
`;

export const AboutMeParagraph = styled.p`
  font-weight: var(--weight-text);
  font-style: normal;
  font-size: var(--text-body);
  line-height: 1.5;
  letter-spacing: 0;
  margin: 0 0 14px 0;
  color: var(--ink);

  &:last-of-type {
    margin: 0;
  }
`;

/* Two by two while each cell still holds "@worldofdancepoland, Город" without
   squeezing; a single column of rows as soon as the block gets narrower. Sized
   by the block itself, because its width does not follow the screen. */
export const AchievementsBox = styled.div`
  width: 100%;
  container-type: inline-size;
`;

export const AchievementsList = styled.ul`
  list-style: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  padding: 0;
  margin: 0;

  @container (min-width: 400px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 24px;
  }
`;

export const AchievementItem = styled.li`
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  column-gap: 12px;
  align-items: baseline;
  padding: 13px 0;
  margin: 0;
  border-top: 1px solid rgba(0, 0, 0, 0.1);

  &:last-child {
    border-bottom: 1px solid rgba(0, 0, 0, 0.1);
  }

  @container (min-width: 400px) {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 6px;
    align-content: start;
    padding: 16px 0;

    &:nth-last-child(-n + 2) {
      border-bottom: 1px solid rgba(0, 0, 0, 0.1);
    }
  }
`;

export const AchievementResult = styled.p`
  margin: 0;
  color: var(--ink);
  font-size: 18px;
  font-weight: 400;
  line-height: 1.25;

  @container (min-width: 400px) {
    font-size: var(--text-lead);
  }
`;

export const AchievementInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

export const AchievementName = styled.p`
  margin: 0;
  color: var(--ink);
  font-size: var(--text-body);
  font-weight: 500;
  line-height: 1.3;
`;

export const AchievementMeta = styled.p`
  margin: 0;
  color: var(--ink-muted);
  font-size: var(--text-small);
  font-weight: 400;
  line-height: 1.4;
  overflow-wrap: anywhere;

  & a {
    position: relative;
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    transition: color var(--motion-base, 220ms) var(--ease-standard, ease);

    ${hitArea({ maxHeight: "36px" })}

    @media (hover: hover) and (pointer: fine) {
      &:hover {
        color: var(--brand);
      }
    }
  }
`;

export const AboutMeImageBox = styled.div`
  display: flex;
  flex-direction: column;
  position: relative;
  max-width: 560px;

  @media (max-width: 880px) {
    margin: 0 auto;
  }
`;

export const AboutMeImageFrame = styled.div`
  position: relative;
  width: 100%;
  aspect-ratio: 560 / 635;
  border-radius: var(--radius-slab);
  overflow: hidden;

  @media (max-width: 767px) {
    border-radius: var(--radius-panel);
  }
`;

export const StyledImage = styled(Image)`
  display: block;
  width: 100%;
  height: 100%;
  border-radius: var(--radius-slab);
  object-fit: cover;

  @media (max-width: 767px) {
    border-radius: var(--radius-panel);
  }
`;

export const ImageDescriptionBox = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
`;

export const IconPositionWrap = styled.div`
  position: absolute;
  z-index: 10;
  left: -36px;
  top: -110px;

  & :is(svg, img) {
    max-width: 80%;
    height: auto;
  }

  @media (max-width: 1240px) {
    left: 60px;
    top: -135px;
  }

  @media (max-width: 880px) {
    left: 60px;
    top: -120px;

    & :is(svg, img) {
      width: 70px;
    }
  }

  @media (max-width: 767px) {
    top: -220px;
    left: 30px;

    & :is(svg, img) {
      width: 60px;
    }
  }

  @media (max-width: 450px) {
    top: -176px;

    & :is(svg, img) {
      width: 50px;
    }
  }
`;

export const ImageDescriptionCard = styled.div`
  padding: 60px;
  max-width: 590px;
  width: 100%;
  margin: -86px 0 0 -98px;

  ${glass({
    radius: "var(--radius-slab)",
    bgParam: "rgba(228, 228, 228, 0.4)",
    frostPx: 14,
    depth: 36,
    hoverEffect: false,
  })}

  @media (max-width: 1240px) {
    margin: -106px 0 0 0;
  }

  @media (max-width: 767px) {
    padding: 30px;
    margin: -200px 0 0 0;
    --glass-radius: var(--radius-panel);
  }

  @media (max-width: 450px) {
    margin: -160px 0 0 0;
    & p {
      font-size: var(--text-small);
    }
  }
`;

export const CourseSection = styled.section`
  padding: 100px 50px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 80px;

  @media (max-width: 1240px) {
    padding: 100px 0px;
  }

  @media (max-width: 1024px) {
    padding: 100px 20px;
  }

  @media (max-width: 880px) {
    padding: 40px 20px;
    gap: 30px;
  }
`;

export const CourseTitle = styled(SectionTitleBase)`
  letter-spacing: 0;
  color: var(--ink);
`;

export const CourseOptionsBox = styled.div`
  display: flex;
  gap: 40px;
  align-items: stretch;

  @media (max-width: 1100px) {
    & .courseCardContainer {
      padding: 40px;
      min-width: unset;
      max-width: 100%;
    }
    gap: 20px;

    & > .courseCardContainer:first-of-type .courseCardIconBox {
      top: -30px;
      right: 30px;
      & :is(svg, img) {
        width: 76px;
        height: 122px;
      }
    }

    & > .courseCardContainer:last-of-type .courseCardIconBox {
      top: -24px;
      right: 3px;
      & :is(svg, img) {
        width: 94px;
        height: 104px;
      }
    }
  }

  @media (max-width: 880px) {
    & .courseCardContainer {
      border-radius: var(--radius-panel);
    }
  }

  @media (max-width: 767px) {
    & .courseCardContainer {
      padding: 30px;
      gap: 30px;
    }

    & .courseCardTitle {
      font-size: var(--text-card);
    }
    & .courseCardButton {
      max-width: 100%;
    }
  }

  @media (max-width: 680px) {
    flex-direction: column;
    gap: 40px;
  }
`;

export const FAQSection = styled.section`
  padding: 50px 50px 100px;
  display: flex;

  @media (max-width: 1240px) {
    padding: 50px 0 100px;
  }

  @media (max-width: 1024px) {
    padding: 50px 20px 100px;
  }

  @media (max-width: 880px) {
    padding: 40px 20px 60px;
  }

  @media (max-width: 680px) {
    padding: 40px 20px;
  }
`;

export const ReviewsSection = styled.section`
  box-sizing: border-box;
  position: relative;
  width: 100%;
  min-width: 0;
  padding: 0 50px 100px;

  @media (max-width: 1240px) {
    padding: 0 0 100px;
  }

  @media (max-width: 1024px) {
    padding: 0 20px 100px;
  }

  @media (max-width: 880px) {
    padding: 0 20px 60px;
  }

  @media (max-width: 680px) {
    padding-bottom: 40px;
  }
`;
