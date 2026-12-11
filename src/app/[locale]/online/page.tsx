import { getTranslations } from "next-intl/server";

import HeroMedia from "@/app/[locale]/_shared/hero-media";
import InteractiveCard from "@/components/cards/InteractiveCard";
import Button from "@/components/common/Button";
import StructuredData from "@/components/common/StructuredData";
import { CountUp } from "@/components/other/BlackFriday";
import Contacts from "@/components/other/Contacts";
import { HERO_MEDIA } from "@/constants/hero-media";
import {
  CHOREO_CATALOGUE_PRODUCT_CODES,
  LOVE_ME_IN_THE_MORNING_OFFER_ID,
  SELLABLE_PRODUCTS,
} from "@/constants/sellable-products";
import { isBlackFridayActive } from "@/lib/black-friday";
import { buildLocalizedPageMetadata } from "@/lib/page-metadata";
import { imageFadeProps } from "@/lib/reveal";
import {
  getProductSaleState,
  getProductsSaleState,
  getStorefrontSellableProducts,
  type ProductSaleState,
} from "@/lib/sales-availability";
import { buildBreadcrumbStructuredData, normalizedSiteUrl } from "@/lib/seo";

import { toPlainTitle } from "./_shared/content";
import ProductHero from "./_shared/product-hero";
import { DescriptionParagraph } from "./_shared/section.styles";
import { getOnlineCoursesArray } from "./constants";
import {
  CoursesSection,
  Description,
  IconBox,
  ImageBox,
  IntroductionSection,
  Location,
  MobileImagesBox,
  StudioDanceImage,
  StudioDanceParagraph,
  StudioDanceParagraphs,
  StudioDanceSection,
  StudioDanceTextBox,
  StudioDanceTitle,
  TextBox,
  Title,
} from "./page.styles";

export const generateMetadata = () =>
  buildLocalizedPageMetadata({ pageKey: "online", path: "/online" });

export const dynamic = "force-dynamic";

export default async function Online() {
  const [
    t,
    metadataT,
    commonT,
    blackFridayT,
    catalogProducts,
    choreoSaleState,
    hubSaleState,
    groupSaleState,
    firstTouchSaleState,
  ] = await Promise.all([
    getTranslations("OnlinePage"),
    getTranslations("Metadata"),
    getTranslations("Common"),
    getTranslations("BlackFriday"),
    getStorefrontSellableProducts(),
    getProductsSaleState(
      CHOREO_CATALOGUE_PRODUCT_CODES.map((code) => SELLABLE_PRODUCTS[code].id),
    ),
    getProductsSaleState([SELLABLE_PRODUCTS["inspiration-hub"].id]),
    getProductSaleState(SELLABLE_PRODUCTS["online-group-anna-strok"].id),
    getProductSaleState(SELLABLE_PRODUCTS["first-touch"].id),
  ]);
  const catalogOffers = catalogProducts.flatMap((product) => product.offers);
  // The tutorials on sale share one campaign price; any of them names it.
  const choreoOffer = catalogOffers.find(
    (offer) => offer.id === LOVE_ME_IN_THE_MORNING_OFFER_ID,
  );
  const onlineCoursesArray = getOnlineCoursesArray(
    (key) => t(key),
    (key) => commonT(key),
    choreoSaleState,
    hubSaleState,
    isBlackFridayActive()
      ? {
          label: blackFridayT("ribbon.title"),
          choreoCta: blackFridayT("choreo.cta"),
          choreoHighlight: blackFridayT("choreo.badge"),
          hubCta: blackFridayT("hub.cta"),
          hubHighlight: blackFridayT("hub.badge"),
          choreoFactLabel: blackFridayT("checkout.priceLabel"),
          choreoPrices: choreoOffer?.compareAtPrices
            ? { from: choreoOffer.compareAtPrices, to: choreoOffer.prices }
            : null,
          hubFactLabel: blackFridayT("cards.hubFactLabel"),
          hubFactValue: blackFridayT.rich("cards.hubPlate", {
            n: () => <CountUp from={8} to={16} />,
          }),
        }
      : null,
  );
  // The holiday ribbon goes on what can be bought right now.
  const saleStates: Record<string, ProductSaleState> = {
    "online-group": groupSaleState,
    "inspiration-hub": hubSaleState,
    choreo: choreoSaleState,
    "first-touch": firstTouchSaleState,
  };
  const onlineCoursesStructuredData = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: t("hero.title"),
    itemListElement: onlineCoursesArray.map((course, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: toPlainTitle(String(course.title)),
      url: `${normalizedSiteUrl}${course.buttonHref}`,
    })),
  };

  return (
    <>
      <StructuredData
        data={[
          buildBreadcrumbStructuredData([
            { name: metadataT("breadcrumbHome"), path: "/" },
            { name: t("hero.title"), path: "/online" },
          ]),
          onlineCoursesStructuredData,
        ]}
      />
      <ProductHero
        components={{ Section: IntroductionSection, TextBox }}
        media={
          <HeroMedia
            boxes={{ MobileImagesBox, ImageBox, IconBox }}
            photo={{
              asset: HERO_MEDIA.online,
              alt: metadataT("pages.online.heroImageAlt"),
              mobileSizes: "(max-width: 767px) calc(100vw - 40px), 0px",
              desktopSizes:
                "(max-width: 767px) 0px, (max-width: 920px) 400px, (max-width: 1140px) 550px, 598px",
            }}
            icon={{
              asset: HERO_MEDIA.onlineTelegram,
              mobileSizes: "(max-width: 767px) calc((100vw - 40px) * 0.62), 0px",
              desktopSizes:
                "(max-width: 767px) 0px, (max-width: 920px) 250px, (max-width: 1140px) 350px, 453px",
            }}
          />
        }
      >
        <Title>{t("hero.title")}</Title>
        <Location>{t("hero.location")}</Location>
        <Description>
          <DescriptionParagraph>{t("hero.description.1")}</DescriptionParagraph>
          <DescriptionParagraph>{t("hero.description.2")}</DescriptionParagraph>
        </Description>
      </ProductHero>
      <CoursesSection>
        {onlineCoursesArray.map(({ id, ...course }) => (
          <InteractiveCard
            key={id}
            {...course}
            gift={saleStates[id] === "open"}
            analyticsCollection="online_courses"
            analyticsId={id}
          />
        ))}
      </CoursesSection>
      <StudioDanceSection>
        <StudioDanceTextBox>
          <StudioDanceTitle>{t("studio.title")}</StudioDanceTitle>
          <StudioDanceParagraphs>
            <StudioDanceParagraph>{t("studio.paragraphs.1")}</StudioDanceParagraph>
            <StudioDanceParagraph>{t("studio.paragraphs.2")}</StudioDanceParagraph>
            <StudioDanceParagraph>{t("studio.paragraphs.3")}</StudioDanceParagraph>
          </StudioDanceParagraphs>
          <Button
            buttonText={t("studio.button")}
            width="284px"
            href="/offline"
            analytics={{ id: "online_to_offline", placement: "online_studio" }}
          />
        </StudioDanceTextBox>
        <StudioDanceImage
          {...imageFadeProps}
          src={"/images/online_page_photo.webp"}
          width={502}
          height={628}
          alt={t("studio.imageAlt")}
          sizes="(max-width: 880px) 100vw, 502px"
        />
      </StudioDanceSection>
      <Contacts layout="slab" />
    </>
  );
}
