import assert from "node:assert/strict";
import test from "node:test";

import { buildPurchaseSuccessEmail } from "@/lib/stripe-events/purchase-success-email";

const TITLES = {
  en: "Purchase confirmation",
  pl: "Potwierdzenie zakupu",
  ru: "Подтверждение покупки",
};

const buildEmail = (checkoutLocale: string, showWithdrawalConfirmation: boolean) =>
  buildPurchaseSuccessEmail({
    accessDurationDays: 60,
    accessKind: "telegram-channel",
    amountMinor: "6500",
    checkoutCurrency: "pln",
    checkoutLocale,
    offerLabel: "Without mentor",
    productTitle: "Her Lies",
    receiptLink: null,
    showWithdrawalConfirmation,
    telegramAccessUrl: "https://example.com/invite",
  });

for (const [locale, title] of Object.entries(TITLES)) {
  test(`the ${locale} email confirms the consent, the seller and the complaint address`, () => {
    const email = buildEmail(locale, true);

    for (const body of [email.html, email.text]) {
      assert.ok(body.includes(title));
      assert.ok(body.includes("Hanna Karzhova"));
      assert.ok(body.includes("5273113119"));
      assert.ok(body.includes(`/${locale}/terms`));
      // Only the reply time to a complaint: the consent is repeated as given at checkout.
      assert.equal(body.match(/\b14\b/gu)?.length, 1);
      assert.doesNotMatch(body, /\{email\}/u);
    }
  });

  test(`the ${locale} email has no confirmation when no consent was given`, () => {
    const email = buildEmail(locale, false);

    assert.ok(!email.html.includes(title));
    assert.ok(!email.text.includes(title));
    assert.ok(!email.text.includes("/terms"));
  });
}
