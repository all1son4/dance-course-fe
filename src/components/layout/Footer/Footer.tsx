"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import Button from "@/components/common/Button";
import { SUPPORT_TELEGRAM_URL } from "@/constants/links";
import { COOKIE_CONSENT_OPEN_SETTINGS_EVENT } from "@/lib/cookie-consent";
import { trackCtaClick } from "@/lib/mixpanel-analytics";
import { trimTrailingSlash } from "@/lib/payment-draft";
import { Logo, SmallMail, SmallPhone } from "@/svg";

import FestiveTree from "./FestiveTree";
import {
  AddressBox,
  AddressItem,
  BottomLinks,
  BottomRow,
  Contact,
  ContactBox,
  CookieSettingsButton,
  CopyRight,
  Divider,
  FooterBox,
  InfoBlock,
  LegalLink,
  SupportBlock,
  SupportText,
  TopRow,
} from "./Footer.styles";

const PURCHASE_TERMS_HREF = "/terms";
const PRIVACY_POLICY_HREF = "/privacy-policy";
const COOKIE_POLICY_HREF = "/cookie-policy";
const isPaymentResultPathname = (pathname: string) => {
  const normalizedPathname = trimTrailingSlash(pathname);

  return (
    normalizedPathname.endsWith("/payment/success") ||
    normalizedPathname.endsWith("/payment/failed")
  );
};

/* On the checkout and on a sign-up form the person is in the middle of filling
   something in, so the policies open beside it instead of replacing it. */
const isFormPathname = (pathname: string) =>
  /(^|\/)(payment|signup)(\/|$)/u.test(trimTrailingSlash(pathname));

export default function Footer() {
  const pathname = usePathname();
  const t = useTranslations("Footer");

  if (pathname && isPaymentResultPathname(pathname)) {
    return null;
  }

  const isForm = Boolean(pathname && isFormPathname(pathname));
  const policyTarget = isForm
    ? ({ rel: "noopener noreferrer", target: "_blank" } as const)
    : {};

  const openCookieSettings = () => {
    void trackCtaClick({ id: "cookie_settings", placement: "footer" });
    window.dispatchEvent(new Event(COOKIE_CONSENT_OPEN_SETTINGS_EVENT));
  };

  return (
    <FooterBox>
      {isForm ? null : <FestiveTree />}
      <TopRow>
        <InfoBlock>
          <Logo width={186} height={35} />
          <AddressBox>
            <AddressItem>{t("address.name")}</AddressItem>
            <AddressItem>{t("address.street")}</AddressItem>
            <AddressItem>{t("address.city")}</AddressItem>
            <AddressItem>{t("address.nip")}</AddressItem>
          </AddressBox>
          <ContactBox>
            <Contact>
              <SmallMail />
              <p>{t("contact.email")}</p>
            </Contact>
            <Contact>
              <SmallPhone />
              <p>{t("contact.phone")}</p>
            </Contact>
          </ContactBox>
        </InfoBlock>
        <SupportBlock>
          <SupportText>{t("support.title")}</SupportText>
          <Button
            variant="secondary"
            buttonText={t("support.button")}
            size="sm"
            href={SUPPORT_TELEGRAM_URL}
            target="_blank"
            analytics={{ id: "contact_support", placement: "footer" }}
          />
        </SupportBlock>
      </TopRow>
      <Divider />
      <BottomRow>
        <CopyRight>{t("copyright")}</CopyRight>
        <BottomLinks>
          <LegalLink href={PURCHASE_TERMS_HREF} {...policyTarget}>
            {t("purchaseTerms")}
          </LegalLink>
          <LegalLink
            href={PRIVACY_POLICY_HREF}
            {...policyTarget}
            onClick={() => {
              void trackCtaClick(
                { id: "privacy_policy", placement: "footer" },
                PRIVACY_POLICY_HREF,
              );
            }}
          >
            {t("privacyPolicy")}
          </LegalLink>
          <LegalLink href={COOKIE_POLICY_HREF} {...policyTarget}>
            {t("cookiePolicy")}
          </LegalLink>
          <CookieSettingsButton type="button" onClick={openCookieSettings}>
            {t("cookieSettings")}
          </CookieSettingsButton>
        </BottomLinks>
      </BottomRow>
    </FooterBox>
  );
}
