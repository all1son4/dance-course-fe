import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import {
  getSellableProductById,
  getSellableProductOfferById,
  isInspirationHubOfferId,
  isOnlineGroupLibraryOfferId,
  SELLABLE_PRODUCTS,
} from "@/constants/sellable-products";
import { readAccessInvitation } from "@/db/access-invitations";
import { verifyInvitationPayToken } from "@/lib/access-invitations/pay-link";
import {
  applyBlackFridayToOffer,
  BLACK_FRIDAY_HUB_WEEKS,
  isBlackFridayHubOffer,
} from "@/lib/black-friday";
import { buildMyAccessPath } from "@/lib/my-access/link";
import { logSafeError } from "@/lib/safe-error-log";
import {
  isChoreoChannelOfferId,
  isFirstTouchOfferId,
  isLifetimeChannelOfferId,
  isOnlineGroupAccessOfferId,
  isRenewalDiscountOfferId,
} from "@/lib/telegram/offer-access";

import { ResultCard, ResultContainer } from "../result-page.styles";
import { getResultReceipt } from "../result-receipt";
import SuccessCheckMark from "./success-check-mark";
import SuccessContent from "./success-content";
import { SuccessEntrance } from "./success-entrance.styles";
import SuccessRedirectGuard from "./success-redirect-guard";

// `invitation` is an invitation's pay link: «back to payment» leads to it again.
const CHECKOUT_CONTEXT_KEYS = [
  "product",
  "offer",
  "currency",
  "renewal",
  "invitation",
] as const;

type SuccessPageSearchParams = Record<string, string | string[] | undefined>;
type SuccessPageProps = {
  searchParams?: Promise<SuccessPageSearchParams> | SuccessPageSearchParams;
};

const getParamValue = (searchParams: SuccessPageSearchParams, key: string): string => {
  const value = searchParams[key];

  if (typeof value === "string") {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return (value[0] ?? "").trim();
  }

  return "";
};

export default async function SuccessPage({ searchParams }: SuccessPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const [locale, t, paymentT, productT] = await Promise.all([
    getLocale(),
    getTranslations("PaymentSuccessPage"),
    getTranslations("PaymentPage"),
    getTranslations("SellableProducts"),
  ]);
  const productId = getParamValue(resolvedSearchParams, "product");
  const offerId = getParamValue(resolvedSearchParams, "offer");
  const currencyParam = getParamValue(resolvedSearchParams, "currency").toLowerCase();
  const redirectStatus = getParamValue(
    resolvedSearchParams,
    "redirect_status",
  ).toLowerCase();
  const checkoutSessionId = getParamValue(resolvedSearchParams, "checkout");
  const paymentIntentId = getParamValue(resolvedSearchParams, "payment_intent");
  const contextParams = new URLSearchParams();

  CHECKOUT_CONTEXT_KEYS.forEach((key) => {
    const value = getParamValue(resolvedSearchParams, key);

    if (value) {
      contextParams.set(key, value);
    }
  });

  const contextQuery = contextParams.toString();
  const failedPath = contextQuery ? `/payment/failed?${contextQuery}` : "/payment/failed";
  const paymentPath = contextQuery ? `/payment?${contextQuery}` : "/payment";

  if (!checkoutSessionId || !paymentIntentId || !productId || !offerId) {
    redirect(paymentPath);
  }

  if (redirectStatus === "failed") {
    redirect(failedPath);
  }

  const isFirstTouchPurchase = productId === SELLABLE_PRODUCTS["first-touch"].id;
  const selectedProduct = getSellableProductById(productId);
  const selectedOffer = selectedProduct
    ? getSellableProductOfferById(selectedProduct, offerId)
    : null;

  if (!selectedProduct || !selectedOffer) {
    redirect(paymentPath);
  }

  // The pay link of an invitation: the access came with the invitation, so no
  // Telegram links here; «Мой доступ» is the invitation person's page.
  const invitationPurchaseId = verifyInvitationPayToken(
    getParamValue(resolvedSearchParams, "invitation"),
  );
  const invitationMyAccessPath = invitationPurchaseId
    ? await readAccessInvitation(invitationPurchaseId)
        .then((invitation) => buildMyAccessPath(invitation?.customerId) ?? "")
        .catch((error: unknown) => {
          logSafeError("Failed to read the paid invitation for the success page", error);
          return "";
        })
    : "";
  const isInvitationPayment = invitationPurchaseId !== null;
  const isWithoutMentorPurchase = selectedOffer?.code === "without-mentor";
  const isRenewalPurchase = isRenewalDiscountOfferId(offerId);
  const isOnlineGroupPurchase = isOnlineGroupAccessOfferId(offerId);
  const isHubPurchase = isInspirationHubOfferId(offerId);
  const isLifetimeChannelPurchase = isLifetimeChannelOfferId(offerId);
  const isTelegramAccessPurchase =
    !isInvitationPayment &&
    (isChoreoChannelOfferId(offerId) ||
      isFirstTouchOfferId(offerId) ||
      isLifetimeChannelPurchase ||
      isOnlineGroupPurchase ||
      isHubPurchase);
  const successCase = isInvitationPayment
    ? "invitation"
    : isFirstTouchPurchase
      ? "firstTouch"
      : isHubPurchase
        ? "inspirationHub"
        : isRenewalPurchase
          ? "renewal"
          : isOnlineGroupPurchase
            ? "onlineGroup"
            : isLifetimeChannelPurchase
              ? "birthdayDrop"
              : isWithoutMentorPurchase
                ? "withoutMentor"
                : "withMentor";
  // A full-price Hub bought during Black Friday 2026 runs 16 weeks instead of 8.
  const hubWeeks = isBlackFridayHubOffer(offerId) ? BLACK_FRIDAY_HUB_WEEKS : 8;
  const accessNotice = isInvitationPayment
    ? ""
    : isFirstTouchPurchase
      ? t("accessNotice.firstTouch")
      : isHubPurchase
        ? t("accessNotice.inspirationHub", { weeks: hubWeeks })
        : isLifetimeChannelPurchase
          ? t("accessNotice.birthdayDrop")
          : isChoreoChannelOfferId(offerId)
            ? t("accessNotice.choreo")
            : isOnlineGroupPurchase
              ? t(
                  isOnlineGroupLibraryOfferId(offerId)
                    ? "accessNotice.onlineGroupPlus"
                    : "accessNotice.onlineGroup",
                )
              : "";

  const purchaseCurrency =
    currencyParam === "eur" || currencyParam === "pln" ? currencyParam : undefined;
  const receipt = getResultReceipt({
    currency: purchaseCurrency,
    offer: selectedOffer ? applyBlackFridayToOffer(selectedOffer) : selectedOffer,
    product: selectedProduct,
    translateProduct: (key) => productT(key),
  });

  return (
    <ResultContainer>
      <ResultCard>
        <SuccessRedirectGuard
          checkingText={t("verification.checking")}
          checkoutSessionId={checkoutSessionId}
          failedPath={failedPath}
          homeButtonText={t("buttons.home")}
          paymentIntentId={paymentIntentId}
          pendingText={t("verification.pending")}
          preparingText={paymentT("successVerification.preparing")}
          refreshButtonText={t("verification.refreshButton")}
          supportButtonText={t("telegram.contactSupport")}
          unavailableText={t("verification.unavailable")}
        >
          <SuccessEntrance>
            <SuccessCheckMark />
            <SuccessContent
              accessNotice={accessNotice}
              receipt={receipt}
              checkoutSessionId={checkoutSessionId}
              descriptionLine1={t(`description.${successCase}.line1`)}
              descriptionLine2={t(`description.${successCase}.line2`)}
              dateLocale={locale}
              homeButtonText={t("buttons.home")}
              initialMyAccessUrl={invitationMyAccessPath}
              myAccessButtonText={t("buttons.myAccess")}
              isTelegramAccessPurchase={isTelegramAccessPurchase}
              isRenewalPurchase={isRenewalPurchase}
              offerId={offerId}
              offerCode={selectedOffer.code}
              paymentIntentId={paymentIntentId}
              productId={productId}
              productCode={selectedProduct.code}
              purchaseCurrency={
                currencyParam === "eur" || currencyParam === "pln"
                  ? currencyParam
                  : undefined
              }
              purchaseValue={
                currencyParam === "eur" || currencyParam === "pln"
                  ? selectedOffer.prices[currencyParam]
                  : undefined
              }
              telegramAccessActiveText={t("telegram.active")}
              telegramAccessNames={{
                inspiration: t("telegram.nameInspiration"),
                main: t("telegram.nameMainGroup"),
              }}
              telegramContactSupportText={t("telegram.contactSupport")}
              telegramInspirationLinkText={t("telegram.openInspiration")}
              telegramInspirationUntilLabel={t("telegram.inspirationUntil")}
              telegramMainGroupLinkText={t("telegram.openMainGroup")}
              telegramOpenLinkText={t("telegram.openLink")}
              telegramPendingText={t("telegram.pending")}
              telegramScheduledAfterCohortText={t("telegram.scheduledAfterCohort")}
              telegramScheduledText={
                isOnlineGroupPurchase
                  ? t("telegram.scheduledPlus")
                  : // {date} stays a placeholder: the client fills it in.
                    t("telegram.scheduled", { date: "{date}", weeks: hubWeeks })
              }
              telegramUnavailableText={t("telegram.unavailable")}
              title={t("title")}
            />
          </SuccessEntrance>
        </SuccessRedirectGuard>
      </ResultCard>
    </ResultContainer>
  );
}
