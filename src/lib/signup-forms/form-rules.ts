import type { SignupFormPageData } from "@/db/signup-forms";
import { isPublicOfferCode } from "@/lib/public-sales";

import { toSignupQuestionView } from "./form-state";
import type { SignupFormRules } from "./submission";

/**
 * The rules an answer is checked against, built the same way for the page and for
 * the API. A form bound to a product offers that product's public tariffs, by the
 * same public ids the checkout uses (`?offer=` on the sign-up link).
 */
export const getSignupTariffs = (page: Pick<SignupFormPageData, "offers" | "product">) =>
  page.product
    ? page.offers.filter((offer) => isPublicOfferCode(page.product!.code, offer.code))
    : [];

export const buildSignupFormRules = (
  page: Pick<SignupFormPageData, "form" | "offers" | "product" | "questions">,
  locale: string,
): SignupFormRules => ({
  asksCountry: page.form.asksCountry,
  asksTelegram: page.form.asksTelegram,
  offerIds: getSignupTariffs(page).map((offer) => offer.externalOfferId),
  questions: page.questions.map((question) => toSignupQuestionView(question, locale)),
});
