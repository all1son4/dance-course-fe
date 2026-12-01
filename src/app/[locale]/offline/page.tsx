import { getTranslations } from "next-intl/server";

import HeroMedia from "@/app/[locale]/_shared/hero-media";
import InteractiveCard from "@/components/cards/InteractiveCard";
import StructuredData from "@/components/common/StructuredData";
import SvgAsset from "@/components/common/SvgAsset";
import Contacts from "@/components/other/Contacts";
import OnlinePromoCard from "@/components/other/OnlinePromoCard";
import { HERO_MEDIA } from "@/constants/hero-media";
import { buildLocalizedPageMetadata } from "@/lib/page-metadata";
import { buildBreadcrumbStructuredData } from "@/lib/seo";
import { getPublicSignupLinks } from "@/lib/signup-forms/public-links";

import ProductHero from "../online/_shared/product-hero";
import { getOfflineCoursesArray } from "./constants";
import {
  CardBlock,
  CoursesSection,
  Description,
  IconBox,
  ImageBox,
  IntroductionSection,
  Location,
  MobileImagesBox,
  Paragraph,
  Paragraphs,
  PromoteOnlineSection,
  PromoteTitle,
  TextBlock,
  TextBox,
  Title,
} from "./page.styles";

export const generateMetadata = () =>
  buildLocalizedPageMetadata({ pageKey: "offline", path: "/offline" });

export default async function Offline() {
  // The cards' sign-up buttons follow the forms Anna opens and closes in the admin.
  const [t, metadataT, signupLinks] = await Promise.all([
    getTranslations("OfflinePage"),
    getTranslations("Metadata"),
    getPublicSignupLinks(),
  ]);
  const offlineCoursesArray = getOfflineCoursesArray((key) => t(key), signupLinks);

  return (
    <>
      <StructuredData
        data={buildBreadcrumbStructuredData([
          { name: metadataT("breadcrumbHome"), path: "/" },
          { name: t("hero.title"), path: "/offline" },
        ])}
      />
      <ProductHero
        components={{ Section: IntroductionSection, TextBox }}
        media={
          <HeroMedia
            boxes={{ MobileImagesBox, ImageBox, IconBox }}
            photo={{
              asset: HERO_MEDIA.offline,
              alt: metadataT("pages.offline.heroImageAlt"),
              mobileSizes:
                "(max-width: 420px) calc(100vw - 40px), (max-width: 767px) 380px, 0px",
              desktopSizes:
                "(max-width: 767px) 0px, (max-width: 880px) 400px, (max-width: 960px) 460px, (max-width: 1240px) 500px, 558px",
            }}
            icon={{
              asset: HERO_MEDIA.warsawMap,
              mobileSizes: "(max-width: 550px) 58vw, (max-width: 767px) 95vw, 0px",
              desktopSizes:
                "(max-width: 767px) 0px, (max-width: 880px) 250px, (max-width: 1100px) 310px, 379px",
            }}
          />
        }
      >
        <Title>{t("hero.title")}</Title>
        <Location>{t("hero.location")}</Location>
        <Description>{t("hero.description")}</Description>
      </ProductHero>
      <CoursesSection>
        {offlineCoursesArray.map(({ id, ...course }) => (
          <InteractiveCard
            key={id}
            {...course}
            analyticsCollection="offline_courses"
            analyticsId={id}
          />
        ))}
      </CoursesSection>
      <PromoteOnlineSection>
        <TextBlock>
          <PromoteTitle>{t("promo.title")}</PromoteTitle>
          <Paragraphs>
            <Paragraph>{t("promo.description.1")}</Paragraph>
            <Paragraph>{t("promo.description.2")}</Paragraph>
          </Paragraphs>
        </TextBlock>
        <CardBlock>
          <OnlinePromoCard
            icon={<SvgAsset src="/svg/TelegramGlass.webp" width={115} height={130} />}
            bgColor="rgba(200, 204, 210, 0.4)"
          />
        </CardBlock>
      </PromoteOnlineSection>
      <Contacts layout="slabTight" />
    </>
  );
}
