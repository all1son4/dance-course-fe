"use client";

import { useTranslations } from "next-intl";

import Button from "@/components/common/Button";
import { SUPPORT_TELEGRAM_URL } from "@/constants/links";
import type { ButtonAnalyticsMetadata } from "@/lib/mixpanel-analytics";
import type { CheckoutInvitation } from "@/stores/payment-store";

import {
  SalesClosedActions,
  SalesClosedDescription,
  SalesClosedNotice,
  SalesClosedTitle,
} from "./page.styles";
import type { CheckoutBlockReason } from "./payment.helpers";

/** What the checkout shows instead of the form, one notice per block reason. */
export const CheckoutBlockedNotice = ({
  alternativeTariffHref,
  analyticsCommerceProperties,
  invitation,
  reason,
  selectedProductCompactTitle,
}: {
  alternativeTariffHref: string | null;
  analyticsCommerceProperties: Omit<ButtonAnalyticsMetadata, "id" | "placement">;
  invitation: CheckoutInvitation | null;
  reason: CheckoutBlockReason;
  selectedProductCompactTitle: string;
}) => {
  const t = useTranslations("PaymentPage");
  const commonT = useTranslations("Common");

  switch (reason) {
    // The pay link of an invitation once paid, or closed by the admin: say so, nothing
    // to buy.
    case "invitation_paid":
      return (
        <SalesClosedNotice>
          <SalesClosedTitle>{t("invitation.paid.title")}</SalesClosedTitle>
          <SalesClosedDescription>
            {t("invitation.paid.description")}
          </SalesClosedDescription>
          {invitation?.myAccessPath ? (
            <Button
              size="sm"
              buttonText={t("invitation.paid.myAccess")}
              href={invitation.myAccessPath}
              prefetch={false}
              rel="nofollow"
              analytics={{ id: "open_my_access", placement: "invitation_paid" }}
            />
          ) : null}
        </SalesClosedNotice>
      );
    case "invitation_unavailable":
      return (
        <SalesClosedNotice>
          <SalesClosedTitle>{t("invitation.unavailable.title")}</SalesClosedTitle>
          <SalesClosedDescription>
            {t("invitation.unavailable.description")}
          </SalesClosedDescription>
          <Button
            size="sm"
            buttonText={t("salesClosed.contactButton")}
            href={SUPPORT_TELEGRAM_URL}
            target="_blank"
            analytics={{
              id: "checkout_contact_support",
              placement: "invitation_unavailable",
            }}
          />
        </SalesClosedNotice>
      );
    case "catalog_unavailable":
      return (
        <SalesClosedNotice>
          <SalesClosedTitle>{t("catalogUnavailable.title")}</SalesClosedTitle>
          <SalesClosedDescription>
            {t("catalogUnavailable.description")}
          </SalesClosedDescription>
          <SalesClosedActions>
            {/* Re-read availability on the server without exposing technical details. */}
            <Button
              size="sm"
              buttonText={commonT("refresh")}
              analytics={{
                id: "checkout_retry_catalog",
                placement: "catalog_unavailable",
                ...analyticsCommerceProperties,
              }}
              onClick={() => window.location.reload()}
            />
            <Button
              size="sm"
              variant="secondary"
              buttonText={t("staleLink.catalogButton")}
              href="/online"
              analytics={{
                id: "checkout_back_to_catalog",
                placement: "catalog_unavailable",
                ...analyticsCommerceProperties,
              }}
            />
          </SalesClosedActions>
        </SalesClosedNotice>
      );
    case "stale_link":
      // Before the closed-sales notice: when the link itself is dead, "sales
      // are closed" would be about the fallback product, not the one asked for.
      return (
        <SalesClosedNotice>
          <SalesClosedTitle>{t("staleLink.title")}</SalesClosedTitle>
          <SalesClosedDescription>{t("staleLink.description")}</SalesClosedDescription>
          <Button
            size="sm"
            buttonText={t("staleLink.catalogButton")}
            href="/online"
            analytics={{ id: "checkout_back_to_catalog", placement: "stale_link" }}
          />
        </SalesClosedNotice>
      );
    case "sales_closed":
      return (
        <SalesClosedNotice>
          <SalesClosedTitle>{selectedProductCompactTitle}</SalesClosedTitle>
          <SalesClosedDescription>
            {t(alternativeTariffHref ? "offerUnavailable.title" : "salesClosed.title")}
          </SalesClosedDescription>
          <Button
            size="sm"
            buttonText={t(
              alternativeTariffHref
                ? "offerUnavailable.selectButton"
                : "staleLink.catalogButton",
            )}
            href={alternativeTariffHref ?? "/online"}
            analytics={{
              id: "checkout_back_to_catalog",
              placement: alternativeTariffHref ? "offer_unavailable" : "sales_closed",
              ...analyticsCommerceProperties,
            }}
          />
        </SalesClosedNotice>
      );
    case "renewal_unavailable":
      return (
        <SalesClosedNotice>
          <SalesClosedTitle>{t("renewal.unavailable.title")}</SalesClosedTitle>
          <SalesClosedDescription>
            {t("renewal.unavailable.description")}
          </SalesClosedDescription>
          <Button
            size="sm"
            buttonText={t("salesClosed.contactButton")}
            href={SUPPORT_TELEGRAM_URL}
            target="_blank"
            analytics={{
              id: "checkout_contact_support",
              placement: "renewal_unavailable",
              ...analyticsCommerceProperties,
            }}
          />
        </SalesClosedNotice>
      );
  }
};
