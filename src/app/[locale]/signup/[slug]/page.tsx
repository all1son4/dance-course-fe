import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { cache } from "react";

import { getLocalizedCountryOptions } from "@/constants/countries";
import { buildHeroMediaSrcSet } from "@/constants/hero-media";
import { SELLABLE_PRODUCTS_LIST } from "@/constants/sellable-products";
import { readSignupFormPage } from "@/db/signup-forms";
import { getLocalizedSellableProductOfferLabel } from "@/lib/sellable-products-localization";
import { buildPageMetadata } from "@/lib/seo";
import {
  formatSignupClosesAt,
  signupClosesAtShowsTime,
} from "@/lib/signup-forms/closing-date";
import { buildSignupFormRules, getSignupTariffs } from "@/lib/signup-forms/form-rules";
import { pickLocalizedText, resolveSignupLocale } from "@/lib/signup-forms/form-state";
import { isSignupPreviewTokenValid } from "@/lib/signup-forms/preview-token";

import {
  Fact,
  FactLabel,
  FactNote,
  FactRow,
  FactValue,
  HeroColumn,
  InfoPlate,
  PhotoStage,
  PlateDescription,
  PlateLead,
  SignupSection,
  SignupTitle,
  StagePhoto,
} from "./page.styles";
import { resolveSignupBinding } from "./signup-binding";
import SignupForm, { type SignupFormCopy } from "./signup-form";

// Every visit reads the round's live state: open, full or closed.
export const dynamic = "force-dynamic";

type SignupPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const loadSignupForm = cache((slug: string) => readSignupFormPage(slug));

const NOINDEX: Metadata["robots"] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: { index: false, follow: false, noimageindex: true },
};

const formTexts = (
  form: NonNullable<Awaited<ReturnType<typeof readSignupFormPage>>>["form"],
  locale: string,
) => ({
  description: form.descriptionEn.trim()
    ? pickLocalizedText(
        { en: form.descriptionEn, pl: form.descriptionPl, ru: form.descriptionRu },
        locale,
      )
    : "",
  title: pickLocalizedText(
    { en: form.titleEn, pl: form.titlePl, ru: form.titleRu },
    locale,
  ),
});

export async function generateMetadata({ params }: SignupPageProps): Promise<Metadata> {
  const { slug } = await params;
  const [locale, page, metadataT] = await Promise.all([
    getLocale(),
    loadSignupForm(slug),
    getTranslations("Metadata"),
  ]);
  if (!page || page.state === "draft") return { robots: NOINDEX };

  const { description, title } = formTexts(page.form, locale);
  const binding = resolveSignupBinding({
    place: page.form.place,
    productCode: page.product?.code ?? null,
  });

  // A link sent in Instagram previews with the bound page's picture; search engines
  // never list the form itself.
  return {
    ...buildPageMetadata({
      description: description.slice(0, 200),
      locale,
      ogImageAlt: title,
      ogImagePath: binding.ogImagePath,
      path: `/signup/${slug}`,
      siteName: metadataT("siteName"),
      title,
    }),
    robots: NOINDEX,
  };
}

const firstParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

const catalogueOfferLabel = (externalOfferId: string, locale: string) => {
  const offer = SELLABLE_PRODUCTS_LIST.flatMap((product) => product.offers).find(
    (candidate) => candidate.id === externalOfferId,
  );
  return offer ? getLocalizedSellableProductOfferLabel(offer, locale) : externalOfferId;
};

export default async function SignupPage({ params, searchParams }: SignupPageProps) {
  const [{ slug }, search, rawLocale] = await Promise.all([
    params,
    searchParams,
    getLocale(),
  ]);
  const page = await loadSignupForm(slug);
  // The admin's signed preview link shows a draft or a closed form as if open.
  const isPreview = isSignupPreviewTokenValid(slug, firstParam(search.preview));
  if (!page || (page.state === "draft" && !isPreview)) notFound();

  const locale = resolveSignupLocale(rawLocale);
  const [t, paymentT] = await Promise.all([
    getTranslations("SignupFormPage"),
    getTranslations("PaymentPage"),
  ]);
  const { description, title } = formTexts(page.form, locale);
  const binding = resolveSignupBinding({
    place: page.form.place,
    productCode: page.product?.code ?? null,
  });
  const tariffs = getSignupTariffs(page).map((offer) => ({
    id: offer.externalOfferId,
    label: catalogueOfferLabel(offer.externalOfferId, locale),
  }));
  const requestedOffer = firstParam(search.offer);
  const presetOfferId = tariffs.some((tariff) => tariff.id === requestedOffer)
    ? requestedOffer!
    : null;
  const isOpen = (page.state === "open" || isPreview) && page.round;

  const closesAt = isOpen && page.round?.closesAt ? page.round.closesAt : null;
  const seatsLeft =
    isOpen && page.round?.seatLimit
      ? Math.max(page.round.seatLimit - page.seatsTaken, 0)
      : null;
  const presetTariff =
    tariffs.length > 1
      ? tariffs.find((tariff) => tariff.id === presetOfferId)
      : undefined;
  const hasFacts = Boolean(closesAt || seatsLeft !== null || presetTariff);
  const closingNote = closesAt
    ? t(signupClosesAtShowsTime(closesAt) ? "facts.closesAtTime" : "facts.closesAtDay")
    : "";

  const copy: SignupFormCopy = {
    accepted: {
      back: t("accepted.back"),
      contact: t("accepted.contact"),
      fixHandle: t("accepted.fixHandle"),
      text: t.raw("accepted.text") as string,
      title: t("accepted.title"),
    },
    cardTitle: t("cardTitle"),
    noScript: t("noScript"),
    closed: {
      back: t("closed.back"),
      text: t("closed.text", { form: title }),
      title: t("closed.title"),
    },
    full: {
      back: t("full.back"),
      text: t("full.text", { form: title }),
      title: t("full.title"),
    },
    duplicate: {
      back: t("duplicate.back"),
      contact: t("duplicate.contact"),
      text: t.raw("duplicate.text") as string,
      title: t("duplicate.title"),
    },
    errors: {
      choiceRequired: t("errors.choiceRequired"),
      consent: t("errors.consent"),
      countryInvalid: t("errors.countryInvalid"),
      emailInvalid: t("errors.emailInvalid"),
      emailRequired: t("errors.emailRequired"),
      formChanged: t("errors.formChanged"),
      fullNameRequired: t("errors.fullNameRequired"),
      instagramInvalid: t("errors.instagramInvalid"),
      instagramRequired: t("errors.instagramRequired"),
      network: t("errors.network"),
      rateLimited: t("errors.rateLimited"),
      server: t("errors.server"),
      telegramInvalid: t("errors.telegramInvalid"),
      textRequired: t("errors.textRequired"),
      tooLong: t("errors.tooLong"),
    },
    fields: {
      country: {
        label: t("fields.country.label"),
        placeholder: t("fields.country.placeholder"),
      },
      email: {
        hint: t("fields.email.hint"),
        label: t("fields.email.label"),
        placeholder: t("fields.email.placeholder"),
        suggestion: t("fields.email.suggestion"),
      },
      fullName: {
        label: t("fields.fullName.label"),
        placeholder: t("fields.fullName.placeholder"),
      },
      instagram: {
        label: t("fields.instagram.label"),
        placeholder: t("fields.instagram.placeholder"),
      },
      tariff: { label: t("fields.tariff.label") },
      telegram: {
        label: t("fields.telegram.label"),
        placeholder: t("fields.telegram.placeholder"),
      },
      textPlaceholder: t("fields.textPlaceholder"),
    },
    optional: t("optional"),
    sending: t("sending"),
    severalOptions: t("severalOptions"),
    submit: t("submit"),
  };

  return (
    <SignupSection>
      <HeroColumn $hasPhoto={Boolean(binding.heroAsset)}>
        <SignupTitle>{title}</SignupTitle>
        <PhotoStage data-signup-stage $hasPhoto={Boolean(binding.heroAsset)}>
          {binding.heroAsset ? (
            <StagePhoto
              src={binding.heroAsset.src}
              srcSet={buildHeroMediaSrcSet(binding.heroAsset)}
              sizes="(max-width: 920px) 100vw, 640px"
              alt=""
              aria-hidden="true"
              decoding="async"
              fetchPriority="high"
            />
          ) : null}
          {isOpen || description ? (
            <InfoPlate $onPhoto={Boolean(binding.heroAsset)}>
              {isOpen ? <PlateLead>{t("lead")}</PlateLead> : null}
              {description ? <PlateDescription>{description}</PlateDescription> : null}
              {hasFacts ? (
                <FactRow>
                  {closesAt ? (
                    <Fact>
                      <FactLabel>{t("facts.closesAt")}</FactLabel>
                      <FactValue>{formatSignupClosesAt(closesAt, locale)}</FactValue>
                      {/* A time is Warsaw's, a day alone counts in full. */}
                      {closingNote ? <FactNote>{closingNote}</FactNote> : null}
                    </Fact>
                  ) : null}
                  {seatsLeft !== null && page.round?.seatLimit ? (
                    <Fact>
                      <FactLabel>{t("facts.seats")}</FactLabel>
                      <FactValue>
                        {t("facts.seatsValue", {
                          left: seatsLeft,
                          total: page.round.seatLimit,
                        })}
                      </FactValue>
                    </Fact>
                  ) : null}
                  {presetTariff ? (
                    <Fact>
                      <FactLabel>{t("facts.tariff")}</FactLabel>
                      <FactValue>{presetTariff.label}</FactValue>
                    </Fact>
                  ) : null}
                </FactRow>
              ) : null}
            </InfoPlate>
          ) : null}
        </PhotoStage>
      </HeroColumn>

      {/* One component for open and closed: a refresh after a refused send
          changes its props rather than mounting a second closed card. */}
      <SignupForm
        backPath={binding.backPath}
        closedAs={isOpen ? null : page.state === "full" ? "full" : "closed"}
        consentText={paymentT.raw("agreements.privacyPolicyAcknowledgement") as string}
        copy={copy}
        countryOptions={getLocalizedCountryOptions(locale)}
        formTitle={title}
        locale={locale}
        presetOfferId={presetOfferId ?? (tariffs.length === 1 ? tariffs[0].id : null)}
        previewNote={
          // An open form is the real one: a forwarded preview link must not stop
          // anyone from signing up.
          isPreview && page.state !== "open"
            ? "Предпросмотр: так форму видят на сайте. Ответ не отправится."
            : ""
        }
        productCode={page.product?.code ?? null}
        rules={buildSignupFormRules(page, locale)}
        slug={slug}
        tariffs={tariffs}
      />
    </SignupSection>
  );
}
