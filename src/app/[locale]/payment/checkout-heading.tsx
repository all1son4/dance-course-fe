"use client";

import { useTranslations } from "next-intl";

import type { CheckoutInvitation } from "@/stores/payment-store";

import {
  CheckoutProgress,
  CheckoutProgressFill,
  CheckoutProgressText,
  CheckoutProgressTrack,
  PaymentDescription,
  PaymentTitle,
  TextBox,
} from "./page.styles";

/**
 * The page title, how far the buyer has come and, on a renewal, what it renews; on
 * an invitation's pay link, what the payment is for.
 */
export const CheckoutHeading = ({
  invitation,
  isCheckoutBlocked,
  isCheckoutReady,
  isHubDiscountCheckout,
  isRenewalCheckout,
  progressRatio,
  stepText,
}: {
  invitation: CheckoutInvitation | null;
  isCheckoutBlocked: boolean;
  isCheckoutReady: boolean;
  isHubDiscountCheckout: boolean;
  isRenewalCheckout: boolean;
  progressRatio: number;
  stepText: string;
}) => {
  const t = useTranslations("PaymentPage");

  return (
    <TextBox>
      <PaymentTitle>{t(invitation ? "invitation.title" : "title")}</PaymentTitle>
      {!isCheckoutBlocked && (
        <CheckoutProgress>
          <CheckoutProgressTrack
            aria-label={stepText}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={Math.round(progressRatio * 100)}
            role="progressbar"
          >
            <CheckoutProgressFill style={{ transform: `scaleX(${progressRatio})` }} />
          </CheckoutProgressTrack>
          <CheckoutProgressText>
            {stepText}
            {isCheckoutReady ? null : <span>, {t("progress.duration")}</span>}
          </CheckoutProgressText>
        </CheckoutProgress>
      )}
      {!isCheckoutBlocked && invitation ? (
        <PaymentDescription>
          {invitation.cohortTitle
            ? t("invitation.descriptionCohort", { cohort: invitation.cohortTitle })
            : t("invitation.descriptionPlace", { product: "Inspiration Hub" })}
        </PaymentDescription>
      ) : null}
      {!isCheckoutBlocked && isRenewalCheckout ? (
        <PaymentDescription>
          {t(isHubDiscountCheckout ? "hubDiscount.description" : "renewal.description")}
        </PaymentDescription>
      ) : null}
    </TextBox>
  );
};
