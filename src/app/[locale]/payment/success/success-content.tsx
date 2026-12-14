"use client";

import { useEffect, useState } from "react";

import Button from "@/components/common/Button";
import { useCookieConsent } from "@/components/common/CookieConsent";
import { SUPPORT_TELEGRAM_URL } from "@/constants/links";
import { recordBirthdayOfferPurchase } from "@/lib/birthday-popup";
import { trackAnalyticsEventOncePerSession } from "@/lib/mixpanel-analytics";
import { PAYMENT_CHECKOUT_DRAFT_STORAGE_KEY } from "@/lib/payment-draft";

import {
  ResultActions,
  ResultMeta,
  ResultParagraph,
  ResultParagraphs,
  ResultReceipt,
  ResultTitle,
} from "../result-page.styles";
import type { ResultReceiptLine } from "../result-receipt";
import { insertSuccessDate } from "./success-outcome";
import TelegramAccessButton from "./telegram-access-button";

type SuccessContentProps = {
  accessNotice: string;
  /** What was paid for, shown under the title; absent when the link lacks it. */
  receipt?: ResultReceiptLine | null;
  checkoutSessionId: string;
  dateLocale: string;
  descriptionLine1: string;
  descriptionLine2: string;
  /** «Мой доступ» button label (HUB-D31); the link itself arrives with the access answer. */
  myAccessButtonText: string;
  /** «Мой доступ» known up front (an invitation's pay link): no access answer to wait for. */
  initialMyAccessUrl?: string;
  homeButtonText: string;
  isTelegramAccessPurchase: boolean;
  isRenewalPurchase: boolean;
  offerCode: string;
  offerId: string;
  paymentIntentId: string;
  productId: string;
  productCode: string;
  purchaseCurrency?: "eur" | "pln";
  purchaseValue?: number;
  /** Names the access in a notice; the button labels stay calls to action. */
  telegramAccessNames: { inspiration: string; main: string };
  telegramAccessActiveText: string;
  telegramContactSupportText: string;
  telegramInspirationLinkText: string;
  telegramInspirationUntilLabel: string;
  telegramMainGroupLinkText: string;
  telegramOpenLinkText: string;
  telegramPendingText: string;
  telegramScheduledAfterCohortText: string;
  telegramScheduledText: string;
  telegramUnavailableText: string;
  title: string;
};

export default function SuccessContent({
  accessNotice,
  receipt,
  checkoutSessionId,
  dateLocale,
  descriptionLine1,
  descriptionLine2,
  homeButtonText,
  initialMyAccessUrl = "",
  myAccessButtonText,
  isTelegramAccessPurchase,
  isRenewalPurchase,
  offerCode,
  offerId,
  paymentIntentId,
  productId,
  productCode,
  purchaseCurrency,
  purchaseValue,
  telegramAccessNames,
  telegramAccessActiveText,
  telegramContactSupportText,
  telegramInspirationLinkText,
  telegramInspirationUntilLabel,
  telegramMainGroupLinkText,
  telegramOpenLinkText,
  telegramPendingText,
  telegramScheduledAfterCohortText,
  telegramScheduledText,
  telegramUnavailableText,
  title,
}: SuccessContentProps) {
  const { canUseAnalytics, canUseFunctionalStorage } = useCookieConsent();

  // This component renders behind the verification guard, so reaching it means
  // the payment intent really did succeed - the campaign popup can retire and
  // the checkout draft is finished (redirect-based payment methods land here
  // without passing through the in-page completion path that clears it).
  useEffect(() => {
    recordBirthdayOfferPurchase(offerId, canUseFunctionalStorage);

    try {
      sessionStorage.removeItem(PAYMENT_CHECKOUT_DRAFT_STORAGE_KEY);
    } catch {
      // Strict storage policies must not break the success page.
    }
  }, [canUseFunctionalStorage, offerId]);

  useEffect(() => {
    if (!canUseAnalytics) {
      return;
    }

    void trackAnalyticsEventOncePerSession(
      "purchase_completed",
      {
        ...(purchaseCurrency ? { currency: purchaseCurrency } : {}),
        is_renewal: isRenewalPurchase,
        offer_code: offerCode,
        offer_id: offerId,
        product_code: productCode,
        product_id: productId,
        ...(typeof purchaseValue === "number" ? { value: purchaseValue } : {}),
      },
      paymentIntentId,
    );
  }, [
    canUseAnalytics,
    isRenewalPurchase,
    offerCode,
    offerId,
    paymentIntentId,
    productCode,
    productId,
    purchaseCurrency,
    purchaseValue,
  ]);
  const [inspirationAccessExpiresAt, setInspirationAccessExpiresAt] = useState("");
  const [myAccessUrl, setMyAccessUrl] = useState(initialMyAccessUrl);
  // Russian long dates already end in "г." - no second full stop after those.
  const formattedInspirationExpiry = inspirationAccessExpiresAt
    ? new Intl.DateTimeFormat(dateLocale, {
        dateStyle: "long",
        timeZone: "Europe/Warsaw",
      }).format(new Date(inspirationAccessExpiresAt))
    : "";
  const formatScheduledText = (accessStartsAt: string) =>
    accessStartsAt
      ? insertSuccessDate(
          telegramScheduledText,
          new Intl.DateTimeFormat(dateLocale, {
            dateStyle: "long",
            timeZone: "Europe/Warsaw",
          }).format(new Date(accessStartsAt)),
        )
      : telegramScheduledAfterCohortText;
  const inspirationAccessExpiryText = formattedInspirationExpiry
    ? `${telegramInspirationUntilLabel} ${formattedInspirationExpiry}${formattedInspirationExpiry.endsWith(".") ? "" : "."}`
    : "";
  return (
    <>
      <ResultTitle>{title}</ResultTitle>
      {receipt ? (
        <ResultReceipt>
          <span>{receipt.title}</span>
          <b>{receipt.amount}</b>
        </ResultReceipt>
      ) : null}
      <ResultParagraphs>
        {descriptionLine1 ? <ResultParagraph>{descriptionLine1}</ResultParagraph> : null}
        {descriptionLine2 ? <ResultParagraph>{descriptionLine2}</ResultParagraph> : null}
        {accessNotice ? <ResultMeta>{accessNotice}</ResultMeta> : null}
        {inspirationAccessExpiryText ? (
          <ResultMeta>{inspirationAccessExpiryText}</ResultMeta>
        ) : null}
      </ResultParagraphs>
      <ResultActions>
        {isTelegramAccessPurchase ? (
          <TelegramAccessButton
            accessNames={telegramAccessNames}
            activeText={telegramAccessActiveText}
            buttonText={telegramOpenLinkText}
            checkoutSessionId={checkoutSessionId}
            inspirationButtonText={telegramInspirationLinkText}
            mainButtonText={telegramMainGroupLinkText}
            offerId={offerId}
            paymentIntentId={paymentIntentId}
            pendingText={telegramPendingText}
            productId={productId}
            scheduledText={formatScheduledText}
            supportButtonText={telegramContactSupportText}
            supportHref={SUPPORT_TELEGRAM_URL}
            unavailableText={telegramUnavailableText}
            onInspirationExpiryChange={setInspirationAccessExpiresAt}
            onMyAccessUrlChange={setMyAccessUrl}
          />
        ) : null}
        {myAccessUrl ? (
          <Button
            buttonText={myAccessButtonText}
            href={myAccessUrl}
            analytics={{
              id: "open_my_access",
              placement: "success_result",
              offer_id: offerId,
              product_id: productId,
            }}
            prefetch={false}
            rel="nofollow"
            variant="secondary"
          />
        ) : null}
        <Button
          buttonText={homeButtonText}
          href="/"
          variant="secondary"
          analytics={{ id: "back_home", placement: "success_result" }}
        />
      </ResultActions>
    </>
  );
}
