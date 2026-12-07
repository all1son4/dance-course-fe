import {
  CHOREO_CATALOGUE_PRODUCT_CODES,
  type SellableProduct,
} from "@/constants/sellable-products";

/** Renewal offers have their own verified links and cannot open public sales. */
export const isPublicOfferCode = (productCode: string, offerCode: string) => {
  if (productCode === "online-group-anna-strok") {
    return offerCode === "standard" || offerCode === "library-access";
  }
  if (productCode === "inspiration-hub") return offerCode === "hub-access";
  return true;
};

const getPublicProductOffers = (product: SellableProduct) =>
  product.offers.filter((offer) => isPublicOfferCode(product.code, offer.code));

export const getOpenPublicProductOffers = (product: SellableProduct) =>
  product.salesEnabled
    ? getPublicProductOffers(product).filter((offer) => offer.salesEnabled)
    : [];

export const getAlternativeTariffHref = (product: SellableProduct, offerId: string) => {
  if (!getOpenPublicProductOffers(product).some((offer) => offer.id !== offerId)) {
    return null;
  }
  if (product.code === "online-group-anna-strok") return "/online/group#tariffs";
  if (CHOREO_CATALOGUE_PRODUCT_CODES.includes(product.code)) {
    return "/online/choreo#choreo-section";
  }
  return null;
};
