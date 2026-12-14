import { getLocale } from "next-intl/server";

import { getLocalizedCountryOptions } from "@/constants/countries";
import {
  DEFAULT_CHECKOUT_PRODUCT,
  getDefaultCheckoutCurrencyByLocale,
  getResolvedCheckoutCurrency,
  type SellableProduct,
} from "@/constants/sellable-products";
import {
  getInvitationCheckoutState,
  readAccessInvitation,
} from "@/db/access-invitations";
import { getSellableProductsWithDatabaseCommercialData } from "@/db/sellable-products";
import { verifyInvitationPayToken } from "@/lib/access-invitations/pay-link";
import { applyBlackFridayToProducts } from "@/lib/black-friday";
import { buildMyAccessPath } from "@/lib/my-access/link";
import { logSafeError } from "@/lib/safe-error-log";
import type { CheckoutInvitation } from "@/stores/payment-store";

import { getCheckoutSelectionFromSearch } from "./payment.helpers";
import PaymentRouteClient from "./payment-page-client";

type PaymentPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const firstSearchParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

const serializeSearchParams = (
  searchParams: Record<string, string | string[] | undefined>,
) => {
  const result = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      value.forEach((item) => result.append(key, item));
    } else if (value !== undefined) {
      result.set(key, value);
    }
  }

  const serialized = result.toString();

  return serialized ? `?${serialized}` : "";
};

// Checkout must arrive with an authoritative product, price and sales state in
// its first HTML. A client-side catalogue fetch made the form visibly change
// after hydration and briefly exposed stale static catalogue data.
export const dynamic = "force-dynamic";

const loadAuthoritativeCheckoutCatalog = async (): Promise<SellableProduct[] | null> => {
  try {
    const products = await getSellableProductsWithDatabaseCommercialData();

    if (products.length > 0) {
      return applyBlackFridayToProducts(products);
    }

    console.error("Authoritative sellable product catalog is empty in checkout");
  } catch (error) {
    logSafeError("Failed to load authoritative checkout catalog", error);
  }

  return null;
};

/**
 * The pay link of an invitation (`?invitation=`): its own product and tariff, the
 * person's name and email, and whether it is still open. A link the site did not
 * sign, or one naming no invitation, says it no longer works.
 */
const loadCheckoutInvitation = async (token: string): Promise<CheckoutInvitation> => {
  const unavailable: CheckoutInvitation = {
    cohortTitle: null,
    email: "",
    fullName: "",
    myAccessPath: null,
    offerId: DEFAULT_CHECKOUT_PRODUCT.defaultOfferId,
    productId: DEFAULT_CHECKOUT_PRODUCT.id,
    state: "unavailable",
    token,
  };
  const purchaseId = verifyInvitationPayToken(token);
  if (!purchaseId) return unavailable;

  // A failed read is no answer about the link: the error page offers to try again.
  const invitation = await readAccessInvitation(purchaseId);
  if (!invitation?.productExternalId || !invitation.offerExternalId) return unavailable;

  const state = getInvitationCheckoutState(invitation);
  return {
    cohortTitle: invitation.cohortTitle,
    email: invitation.customerEmailSnapshot ?? "",
    fullName: invitation.customerFullNameSnapshot ?? "",
    // «Мой доступ» opens the person's page: only for «already paid», never on the form.
    myAccessPath: state === "paid" ? buildMyAccessPath(invitation.customerId) : null,
    offerId: invitation.offerExternalId,
    productId: invitation.productExternalId,
    state,
    token,
  };
};

export default async function PaymentPage({ searchParams }: PaymentPageProps) {
  // The catalogue read does not depend on locale or the query string, so the
  // database round trip overlaps them instead of queueing behind them.
  const [locale, resolvedSearchParams, sellableProducts] = await Promise.all([
    getLocale(),
    searchParams,
    loadAuthoritativeCheckoutCatalog(),
  ]);

  const initialSearchKey = serializeSearchParams(resolvedSearchParams);
  // The same reading as on the client, so the first HTML already shows the product
  // a short Hub link stands for instead of flashing the default one.
  const initialSelection = getCheckoutSelectionFromSearch(
    new URLSearchParams(initialSearchKey),
  );
  const invitationToken = firstSearchParam(resolvedSearchParams.invitation)?.trim();
  const invitation = invitationToken
    ? await loadCheckoutInvitation(invitationToken)
    : null;
  const currencyParam = firstSearchParam(resolvedSearchParams.currency);
  const currency = currencyParam
    ? getResolvedCheckoutCurrency(currencyParam)
    : getDefaultCheckoutCurrencyByLocale(locale);

  return (
    <PaymentRouteClient
      // Resolved here so the select carries its final, sorted labels in the
      // first HTML instead of ISO codes that get relabelled after hydration.
      countryOptions={getLocalizedCountryOptions(locale)}
      initialSearchKey={initialSearchKey}
      paymentInitialization={{
        currency,
        invitation,
        locale,
        offerId: initialSelection.offerId ?? undefined,
        productId: initialSelection.productId ?? undefined,
        renewalCampaignSlug: firstSearchParam(resolvedSearchParams.renewal),
        sellableProducts,
      }}
    />
  );
}
