"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import Button from "@/components/common/Button";

import {
  ActionButtonWrap,
  BannerActions,
  BannerCard,
  BannerDescription,
  BannerHint,
  BannerIntro,
  BannerLink,
  BannerTitle,
  BannerViewport,
  Categories,
  CategoryCard,
  CategoryDescription,
  CategoryInfo,
  CategoryTitle,
  CategoryToggle,
  InlineSettings,
  InlineSettingsContent,
  SettingsIconButton,
  StaticTag,
} from "./CookieConsentBanner.styles";
import { useCookieConsent } from "./CookieConsentProvider";

const GearIcon = ({ size = 24 }: { size?: number }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="lucide lucide-settings-icon lucide-settings"
  >
    <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const BANNER_TITLE_ID = "cookie-banner-title";
const BANNER_SETTINGS_ID = "cookie-banner-settings";

/**
 * The banner unmounts after a choice; a keyboard user whose focus was on its
 * button would land on <body>. Hand focus to the page's main region instead.
 */
const keepFocusAfter = (action: () => void) => () => {
  const wasInside = Boolean(
    document.activeElement?.closest(`[aria-labelledby="${BANNER_TITLE_ID}"]`),
  );
  action();
  if (wasInside) {
    document.getElementById("main-content")?.focus();
  }
};

const CONSENT_CATEGORY_KEYS = ["necessary", "functional", "analytics"] as const;

type ConsentCategoryKey = (typeof CONSENT_CATEGORY_KEYS)[number];

export default function CookieConsentBanner() {
  const t = useTranslations("CookieConsent");
  const pathname = usePathname();
  const {
    selection,
    isReady,
    isBannerVisible,
    isSettingsOpen,
    openSettings,
    closeSettings,
    acceptAll,
    rejectOptional,
    saveCustom,
  } = useCookieConsent();

  if (!isReady) {
    return null;
  }

  const bannerDescription = t.rich("banner.description", {
    cookies: (chunks) => <BannerLink href="/cookie-policy">{chunks}</BannerLink>,
  });

  // A sign-up form asks for nothing optional, like a Google Form: the first-visit
  // prompt waits for the next page, while the footer's settings still open here.
  const isQuietPage = pathname?.startsWith("/signup/") ?? false;
  const shouldRenderPanel = (isBannerVisible && !isQuietPage) || isSettingsOpen;
  const functionalEnabled = selection.functional;
  const analyticsEnabled = selection.analytics;

  if (!shouldRenderPanel) {
    return null;
  }

  const renderConsentCategory = (categoryKey: ConsentCategoryKey) => {
    const isNecessary = categoryKey === "necessary";
    const isFunctional = categoryKey === "functional";
    const checked = isFunctional ? functionalEnabled : analyticsEnabled;

    return (
      <CategoryCard key={categoryKey}>
        <CategoryInfo>
          <CategoryTitle>{t(`settings.categories.${categoryKey}.title`)}</CategoryTitle>
          <CategoryDescription>
            {t(`settings.categories.${categoryKey}.description`)}
          </CategoryDescription>
        </CategoryInfo>

        {isNecessary ? (
          <StaticTag>{t("settings.categories.necessary.alwaysOn")}</StaticTag>
        ) : (
          <CategoryToggle
            ariaLabel={t(`settings.categories.${categoryKey}.title`)}
            checked={checked}
            onChange={(nextChecked) => {
              saveCustom(
                isFunctional
                  ? {
                      functional: nextChecked,
                      analytics: analyticsEnabled,
                    }
                  : {
                      functional: functionalEnabled,
                      analytics: nextChecked,
                    },
              );
            }}
          />
        )}
      </CategoryCard>
    );
  };

  return (
    <BannerViewport data-print-hidden="" data-scroll-lock-offset="">
      {/* A non-modal panel, not a dialog: the page stays usable behind it. */}
      <BannerCard role="region" aria-labelledby={BANNER_TITLE_ID}>
        <BannerIntro>
          <BannerTitle id={BANNER_TITLE_ID}>{t("banner.title")}</BannerTitle>
          <BannerDescription>{bannerDescription}</BannerDescription>
          <BannerHint>{t("banner.defaultNote")}</BannerHint>
        </BannerIntro>

        {/* Collapsed to 0fr the toggles are invisible but still focusable without `inert`. */}
        <InlineSettings
          id={BANNER_SETTINGS_ID}
          $isOpen={isSettingsOpen}
          aria-hidden={!isSettingsOpen}
          inert={!isSettingsOpen}
        >
          <InlineSettingsContent $isOpen={isSettingsOpen}>
            <Categories>{CONSENT_CATEGORY_KEYS.map(renderConsentCategory)}</Categories>
          </InlineSettingsContent>
        </InlineSettings>

        <BannerActions>
          <ActionButtonWrap>
            <Button
              variant="primary"
              size="sm"
              width="100%"
              buttonText={t("banner.acceptAll")}
              onClick={keepFocusAfter(acceptAll)}
            />
          </ActionButtonWrap>
          <ActionButtonWrap>
            <Button
              variant="secondary"
              size="sm"
              width="100%"
              buttonText={t("banner.declineOptional")}
              onClick={keepFocusAfter(rejectOptional)}
            />
          </ActionButtonWrap>
          <ActionButtonWrap>
            <SettingsIconButton
              type="button"
              onClick={isSettingsOpen ? closeSettings : openSettings}
              aria-label={t("banner.settings")}
              title={t("banner.settings")}
              aria-expanded={isSettingsOpen}
              aria-controls={BANNER_SETTINGS_ID}
            >
              <GearIcon />
            </SettingsIconButton>
          </ActionButtonWrap>
        </BannerActions>
      </BannerCard>
    </BannerViewport>
  );
}
