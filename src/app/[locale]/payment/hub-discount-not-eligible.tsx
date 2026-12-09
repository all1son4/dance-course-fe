"use client";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import {
  buildCheckoutHref,
  INSPIRATION_HUB_ACCESS_OFFER_ID,
} from "@/constants/sellable-products";
import { trackCtaClick } from "@/lib/mixpanel-analytics";

import { AgreementLink } from "./page.styles";
import type { PaymentStoreInstance } from "./payment.helpers";

/** The Hub discount's status line for a buyer it does not apply to. */
export const HubDiscountNotEligible = observer(function HubDiscountNotEligible({
  paymentStore,
}: {
  paymentStore: PaymentStoreInstance;
}) {
  const t = useTranslations("PaymentPage");
  const hubFullPriceHref = `${buildCheckoutHref({
    offerId: INSPIRATION_HUB_ACCESS_OFFER_ID,
    productId: paymentStore.selectedProduct.id,
  })}&currency=${paymentStore.selectedCurrency}`;

  return (
    <>
      {t("hubDiscount.notEligible")}{" "}
      <AgreementLink
        href={hubFullPriceHref}
        onClick={() => {
          void trackCtaClick(
            {
              id: "hub_discount_full_price",
              placement: "hub_discount_not_eligible",
              currency: paymentStore.selectedCurrency,
              offer_id: INSPIRATION_HUB_ACCESS_OFFER_ID,
              product_id: paymentStore.selectedProduct.id,
            },
            hubFullPriceHref,
          );
        }}
      >
        {t("hubDiscount.fullPriceLink")}
      </AgreementLink>
    </>
  );
});
