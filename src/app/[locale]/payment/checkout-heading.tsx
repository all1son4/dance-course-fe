"use client";

import { useTranslations } from "next-intl";

import {
  CheckoutProgress,
  CheckoutProgressFill,
  CheckoutProgressText,
  CheckoutProgressTrack,
  PaymentDescription,
  PaymentTitle,
  TextBox,
} from "./page.styles";

/** The page title, how far the buyer has come and, on a renewal, what it renews. */
export const CheckoutHeading = ({
  isCheckoutBlocked,
  isCheckoutReady,
  isHubDiscountCheckout,
  isRenewalCheckout,
  progressRatio,
  stepText,
}: {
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
      <PaymentTitle>{t("title")}</PaymentTitle>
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
      {!isCheckoutBlocked && isRenewalCheckout ? (
        <PaymentDescription>
          {t(isHubDiscountCheckout ? "hubDiscount.description" : "renewal.description")}
        </PaymentDescription>
      ) : null}
    </TextBox>
  );
};
