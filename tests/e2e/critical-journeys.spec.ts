import { expect, type Page, test } from "@playwright/test";

import {
  buildCheckoutHref,
  CHOREO_CATALOGUE_PRODUCT_CODES,
  formatOfferPrice,
  SELLABLE_PRODUCTS,
  type SellableProduct,
} from "../../src/constants/sellable-products";
import { BIRTHDAY_CAMPAIGN_ENABLED } from "../../src/lib/birthday-popup/config";
import { getLocalizedSellableProductOfferLabel } from "../../src/lib/sellable-products-localization";

/**
 * The checkout receives its catalogue with the server render, so these specs
 * cannot stub a client fetch to pin the sales state anymore. Instead they read
 * the deployment's authoritative state from the catalog API (kept alive for
 * exactly this) and assert the UI that state must produce. A deployment whose
 * database is down fails the read - and the run - which is what a smoke test
 * of a broken deployment should do.
 */
const readAuthoritativeCatalog = async (page: Page) => {
  const catalogResponse = await page.request.get("/api/catalog/sellable-products");

  expect(catalogResponse.ok()).toBe(true);

  const catalog = (await catalogResponse.json()) as {
    products: SellableProduct[];
  };

  return catalog.products;
};

test("choreo cards show a separate price and Buy CTA only for a single available tariff", async ({
  page,
}) => {
  const products = await readAuthoritativeCatalog(page);
  const currentProducts = products.filter((product) =>
    CHOREO_CATALOGUE_PRODUCT_CODES.includes(product.code),
  );
  const openProducts = currentProducts.filter(
    (product) =>
      product.salesEnabled && product.offers.some((offer) => offer.salesEnabled),
  );
  await page.goto("/online/choreo");
  const section = page.locator("#choreo-section");
  if (openProducts.length === 0) {
    await expect(page.getByText("Currently unavailable", { exact: true })).toBeVisible();
    await expect(section).toHaveCount(0);
    return;
  }
  let buttonCount = 0;
  for (const product of openProducts) {
    const openOffers = product.offers.filter((offer) => offer.salesEnabled);
    buttonCount += openOffers.length;
    for (const offer of openOffers) {
      const link = section.locator(`a[href*="offer=${offer.id}"]`);
      const price = formatOfferPrice(offer.prices);
      if (openOffers.length === 1) {
        await expect(link).toHaveText("Buy");
        // The price belongs to the card, outside its purchase link.
        await expect(
          link.locator("xpath=../..").getByText(price, { exact: true }),
        ).toBeVisible();
      } else {
        await expect(link).toHaveText(
          `${getLocalizedSellableProductOfferLabel(offer, "en")} ${price}`,
        );
      }
    }
  }
  await expect(section.locator('a[href*="/payment?"]')).toHaveCount(buttonCount);
});

test("[BEH-ENTRY-01] First Touch entry remains a lead dialog instead of direct checkout", async ({
  page,
}) => {
  await page.goto("/online/first-touch");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "“First Touch” course",
    }),
  ).toBeVisible();
  await expect(page.locator('a[href*="/payment?"]')).toHaveCount(0);

  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(
    page.getByRole("dialog", { name: "Reserve a place in First Touch" }),
  ).toBeVisible();
});

test("[BEH-ENTRY-02] Online Group entry follows the authoritative sales switch and its sign-up form", async ({
  page,
}) => {
  const product = SELLABLE_PRODUCTS["online-group-anna-strok"];
  const catalogProducts = await readAuthoritativeCatalog(page);
  const catalogProduct = catalogProducts.find((item) => item.id === product.id);
  const expectedOfferIds =
    catalogProduct?.offers
      .filter(
        (offer) =>
          (offer.code === "standard" || offer.code === "library-access") &&
          offer.salesEnabled,
      )
      .map((offer) => offer.id)
      .sort() ?? [];

  expect(catalogProduct).toBeDefined();

  await page.goto("/online/group");

  // Buy buttons carry the tariff in their accessible name ("Buy — Standard"),
  // so screen readers can tell the two apart.
  const purchaseLinks = page.getByRole("link", { name: /^Buy(?: — .+)?$/u });

  // A plan that cannot be bought leads to the cohort's open sign-up form, with
  // its tariff, or shows its price without any action.
  const planOfferIds =
    catalogProduct?.offers
      .filter((offer) => offer.code === "standard" || offer.code === "library-access")
      .map((offer) => offer.id) ?? [];
  const offerOf = (href: string) =>
    new URL(href, "https://site.invalid").searchParams.get("offer") ?? "";
  const hrefsOf = (name: RegExp) =>
    page
      .getByRole("link", { name })
      .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  const signupHrefs = await hrefsOf(/^Sign up — .+$/u);
  const buyOfferIds = (await hrefsOf(/^Buy(?: — .+)?$/u)).map(offerOf);
  for (const href of signupHrefs) {
    expect(href, href).toMatch(/^\/signup\/[a-z0-9-]+\?offer=/u);
    expect(planOfferIds, href).toContain(offerOf(href));
    // A plan is either bought or signed up for, never both.
    expect(buyOfferIds, href).not.toContain(offerOf(href));
  }

  if (!catalogProduct?.salesEnabled || expectedOfferIds.length === 0) {
    await expect(purchaseLinks).toHaveCount(0);
    await expect(page.locator('a[href*="/payment?"]')).toHaveCount(0);

    if (signupHrefs[0]) {
      const response = await page.goto(signupHrefs[0]);

      expect(response?.status()).toBe(200);
      // The plan cards are cached for 30 seconds: a round closed or filled up
      // meanwhile shows its card instead of the questionnaire.
      await expect(
        page.getByRole("heading", {
          name: /^(Form|Sign-up is closed|No places left)$/u,
        }),
      ).toBeVisible();
    }
    return;
  }

  await expect(purchaseLinks).toHaveCount(expectedOfferIds.length);

  const checkoutContexts = await purchaseLinks.evaluateAll((links) =>
    links.map((link) => {
      const url = new URL((link as HTMLAnchorElement).href);

      return {
        offerId: url.searchParams.get("offer"),
        productId: url.searchParams.get("product"),
      };
    }),
  );

  assertCheckoutContexts(checkoutContexts, product.id, expectedOfferIds);
});

test("the retired Birthday Drop page is not reachable", async ({ page }) => {
  test.skip(BIRTHDAY_CAMPAIGN_ENABLED, "The campaign is live on this build.");

  for (const path of ["/online/birthday-drop", "/ru/online/birthday-drop"]) {
    const response = await page.request.get(path);

    expect(response.status(), path).toBe(404);
  }
});

test("Birthday Drop entry carries the sales switch in its first render", async ({
  page,
}) => {
  test.skip(!BIRTHDAY_CAMPAIGN_ENABLED, "The campaign is retired on this build.");

  const product = SELLABLE_PRODUCTS["choreo-birthday-drop"];
  const catalogProducts = await readAuthoritativeCatalog(page);
  const catalogProduct = catalogProducts.find((item) => item.id === product.id);

  expect(catalogProduct).toBeDefined();

  // The buy button sits in the first viewport, so this page resolves the sales
  // switch before rendering instead of streaming it in: the served HTML must
  // already carry the answer ahead of any streamed chunk. A button that lands
  // late reads as missing and pushes its neighbour aside when it arrives.
  const response = await page.request.get("/online/birthday-drop");

  expect(response.ok()).toBe(true);

  // Scripts carry the RSC payload with every translation in it, so only the
  // markup outside them says what was actually rendered.
  const shell = (await response.text())
    .split('<div hidden id="S:')[0]
    .replace(/<script[\s\S]*?<\/script>/g, "");
  const closedNotice = /Currently unavailable/;

  await page.goto("/online/birthday-drop");

  await expect(
    page.getByRole("heading", { level: 1, name: /The Birthday Drop/ }),
  ).toBeVisible();

  // The sticky duplicate of this button is inert until the reader scrolls
  // past the hero, so the accessible link is the hero button alone.
  const purchaseLinks = page.getByRole("link", { name: /^Buy for / });

  if (!catalogProduct?.salesEnabled) {
    expect(shell).toMatch(closedNotice);
    await expect(page.getByText(closedNotice)).toBeVisible();
    await expect(purchaseLinks).toHaveCount(0);
    await expect(page.locator('a[href*="/payment?"]')).toHaveCount(0);
    return;
  }

  const checkoutHref = buildCheckoutHref({
    offerId: product.defaultOfferId,
    productId: product.id,
  });

  expect(shell).toContain(checkoutHref.replace("&", "&amp;"));
  await expect(purchaseLinks).toHaveCount(1);
  await expect(purchaseLinks).toHaveAttribute("href", checkoutHref);
});

test("a deep link lands below the header, not behind it", async ({ page }) => {
  // The tariff section owns the #tariffs anchor the hero button and every
  // shared link point at. Landing behind the fixed pill hides the heading the
  // link promised, so the offset is part of the journey, not decoration.
  await page.goto("/online/group#tariffs");
  await page.waitForTimeout(1200);

  const landing = await page.evaluate(() => {
    const target = document.getElementById("tariffs");
    const header = document.querySelector("header");

    if (!target || !header) {
      return null;
    }

    return {
      targetTop: Math.round(target.getBoundingClientRect().top),
      headerBottom: Math.round(header.getBoundingClientRect().bottom),
    };
  });

  expect(landing).not.toBeNull();
  expect(landing!.targetTop).toBeGreaterThanOrEqual(landing!.headerBottom);
});

test("the checkout says what opens the payment form", async ({ page }) => {
  const product = SELLABLE_PRODUCTS["first-touch"];
  const catalogProducts = await readAuthoritativeCatalog(page);
  const catalogProduct = catalogProducts.find((item) => item.id === product.id);

  if (!catalogProduct?.salesEnabled) {
    test.skip(true, "Sales are closed on this deployment.");
  }

  await page.goto(
    buildCheckoutHref({ offerId: product.defaultOfferId, productId: product.id }),
  );

  // An empty form has no payment card: without this placeholder the step is
  // missing with nothing to explain it, and the buyer has no idea what to do next.
  await expect(page.getByText(/payment opens here/i)).toBeVisible();
});

test("a loading buy button never moves the UI around it", async ({ page }) => {
  const product = SELLABLE_PRODUCTS["online-group-anna-strok"];
  const catalogProducts = await readAuthoritativeCatalog(page);
  const catalogProduct = catalogProducts.find((item) => item.id === product.id);

  test.skip(
    !catalogProduct?.salesEnabled,
    "Online Group sales are closed on this deployment, so there is no buy button to load",
  );

  await page.goto("/online/group");

  // Hold the checkout navigation back so the loading ring stays on screen.
  await page.route("**/payment**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue().catch(() => undefined);
  });

  // Each tariff card carries its own buy link, named after its plan: the Plus
  // one is the neighbour that must not move while Standard is loading.
  const buyButton = page.getByRole("link", { name: "Buy \u2014 Standard" });
  const label = buyButton.locator("span > span").first();
  const neighbour = page.getByRole("link", { name: "Buy \u2014 Plus" });
  // Document coordinates, not viewport ones: clicking a button this far down
  // the page scrolls it into view first, which would move every viewport-based
  // box without anything having shifted on the page.
  const boxOf = async (locator: typeof buyButton) =>
    locator.evaluate((element) => {
      const rect = element.getBoundingClientRect();

      return [
        rect.x + window.scrollX,
        rect.y + window.scrollY,
        rect.width,
        rect.height,
      ].map(Math.round);
    });
  const before = {
    button: await boxOf(buyButton),
    label: await boxOf(label),
    neighbour: await boxOf(neighbour),
  };

  await buyButton.click({ noWaitAfter: true });

  // The ring opens into the button's own padding: the label glides a few
  // pixels left, while the button and everything around it stay put.
  await expect(buyButton).toHaveAttribute("aria-busy", "true");
  await page.waitForTimeout(600);

  const after = { button: await boxOf(buyButton), label: await boxOf(label) };

  expect(after.button).toEqual(before.button);
  expect(await boxOf(neighbour)).toEqual(before.neighbour);
  expect(after.label?.[1]).toEqual(before.label?.[1]);
  expect(after.label?.[3]).toEqual(before.label?.[3]);
  expect(
    Math.abs((after.label?.[0] ?? 0) - (before.label?.[0] ?? 0)),
  ).toBeLessThanOrEqual(14);
});

test("ordinary checkout has four fresh agreements and no Telegram verification", async ({
  page,
}) => {
  const product = SELLABLE_PRODUCTS["first-touch"];
  const offer = product.offers[0];
  const catalogProducts = await readAuthoritativeCatalog(page);
  const authoritativeProduct = catalogProducts.find((item) => item.id === product.id);

  expect(authoritativeProduct).toBeDefined();

  await page.goto(`/payment?product=${product.id}&offer=${offer.id}`);

  await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();

  if (!authoritativeProduct?.salesEnabled) {
    // Closed sales must render as an explicit state on the checkout too.
    await expect(page.getByText("Currently unavailable")).toBeVisible();
    await expect(page.locator('form input[type="checkbox"]')).toHaveCount(0);
    return;
  }

  await expect(page.getByRole("button", { name: "Confirm Telegram" })).toHaveCount(0);

  // The four agreements behind the one "accept the purchase terms" box.
  const agreements = page.locator(
    'form input[type="checkbox"]:not([name="checkout-accept-all"])',
  );
  await expect(agreements).toHaveCount(4);

  const agreementState = await agreements.evaluateAll((inputs) =>
    inputs.map((input) => {
      const checkbox = input as HTMLInputElement;

      return {
        checked: checkbox.checked,
        disabled: checkbox.disabled,
        name: checkbox.name,
      };
    }),
  );

  expect(agreementState).toEqual([
    {
      checked: false,
      disabled: false,
      name: "immediate_access_consent",
    },
    {
      checked: false,
      disabled: false,
      name: "withdrawal_notice_acknowledgement",
    },
    {
      checked: false,
      disabled: false,
      name: "privacy_policy_acknowledgement",
    },
    {
      checked: false,
      disabled: false,
      name: "digital_content_agreement",
    },
  ]);

  const concealedStripeControls = page.locator('form [aria-hidden="true"][inert]');

  await expect(concealedStripeControls).toHaveCount(1);
});

test("success result stays pending until Stripe confirms success", async ({ page }) => {
  const product = SELLABLE_PRODUCTS["first-touch"];
  const offer = product.offers[0];
  let statusRequestCount = 0;

  await page.route("**/api/stripe/payment-intent/status", async (route) => {
    statusRequestCount += 1;
    await route.fulfill({
      body: JSON.stringify({
        outcome: "processing",
        paymentIntentId: "pi_safe10",
        status: "processing",
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  const searchParams = new URLSearchParams({
    checkout: "checkout_safe10",
    currency: "eur",
    offer: offer.id,
    payment_intent: "pi_safe10",
    product: product.id,
  });

  await page.goto(`/payment/success?${searchParams.toString()}`);

  await expect(page.getByText("Payment successful")).toHaveCount(0);
  await expect(
    page.getByText("Your payment is still processing, so please do not pay again", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  expect(statusRequestCount).toBe(4);
});

test("checkout sends all four accepted agreements with the existing customer fields", async ({
  page,
}) => {
  const product = SELLABLE_PRODUCTS["first-touch"];
  const offer = product.offers[0];
  const catalogProducts = await readAuthoritativeCatalog(page);
  const authoritativeProduct = catalogProducts.find((item) => item.id === product.id);

  test.skip(
    !authoritativeProduct?.salesEnabled,
    "First Touch sales are closed on this deployment, so its checkout form cannot be exercised",
  );

  let resolvePaymentIntentBody!: (body: Record<string, unknown>) => void;
  const paymentIntentBody = new Promise<Record<string, unknown>>((resolve) => {
    resolvePaymentIntentBody = resolve;
  });
  let hasCapturedPaymentIntent = false;

  await page.route("**/api/stripe/payment-intent", async (route) => {
    if (!hasCapturedPaymentIntent) {
      hasCapturedPaymentIntent = true;
      resolvePaymentIntentBody(route.request().postDataJSON() as Record<string, unknown>);
    }

    await route.fulfill({
      body: JSON.stringify({
        errorCode: "consent_evidence_failed",
      }),
      contentType: "application/json",
      status: 503,
    });
  });
  await page.goto(`/payment?product=${product.id}&offer=${offer.id}`);
  await page.getByRole("button", { name: "Reject" }).click();

  // The checkout opens one step at a time: access contacts, then receipt details.
  await page.getByRole("textbox", { name: "Email" }).fill("buyer@example.com");
  // A pasted profile link settles into the bare handle; Telegram is not asked here.
  await page
    .getByRole("textbox", { name: "Instagram username" })
    .fill("https://www.instagram.com/Anna.Test/");
  await expect(page.getByRole("textbox", { name: "Telegram username" })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("textbox", { name: "Full name" }).fill("Anna Test");
  await page.getByRole("combobox", { name: "Country" }).selectOption("PL");
  await page.getByRole("textbox", { name: "City" }).fill("Warsaw");
  await page.getByRole("textbox", { name: "Postal code" }).fill("00-001");
  await page.getByRole("textbox", { name: "Address" }).fill("Main Street 1");
  await page.getByRole("button", { name: "Continue" }).click();

  // Each agreement is still ticked on its own once the full list is shown.
  await page.getByRole("button", { name: "Show all 4 items" }).click();

  const agreementNames = [
    "immediate_access_consent",
    "withdrawal_notice_acknowledgement",
    "privacy_policy_acknowledgement",
    "digital_content_agreement",
  ];

  for (const agreementName of agreementNames) {
    const agreement = page.locator(`input[name="${agreementName}"]`);

    // The box itself (the first span in the label): the text beside it holds a link.
    const box = page.locator(`label[for="${agreementName}"] > span`).first();

    await expect(box.locator("svg")).toHaveCSS("opacity", "0");
    await box.click();
    await expect(agreement).toBeChecked();
    // The buyer must see the tick, not only the hidden input flip: a "+ div"
    // selector once missed the span box and every tick vanished in production.
    await expect(box.locator("svg")).toHaveCSS("opacity", "1");
  }

  const requestBody = await paymentIntentBody;

  expect(requestBody.agreements).toEqual({
    digitalContentAgreement: true,
    immediateAccessConsent: true,
    privacyPolicyAcknowledgement: true,
    withdrawalNoticeAcknowledgement: true,
  });
  expect(requestBody.customerData).toMatchObject({
    instagram: "anna.test",
    nickname: "",
  });
  await expect(page.getByText("Could not open checkout.")).toBeVisible();
});

test("checkout never renders a dead end", async ({ page }) => {
  const product = SELLABLE_PRODUCTS["first-touch"];
  const offer = product.offers[0];

  await page.goto(`/payment?product=${product.id}&offer=${offer.id}`);

  await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();

  // Whatever state the deployment is in - catalogue readable or not, sales
  // open or closed - the visitor must see either the form or an explicit
  // notice, never a blank interactive area.
  const checkoutForm = page.locator("form");
  const blockedNotice = page.getByText(
    /Purchase unavailable|Currently unavailable|Offer unavailable/,
  );

  await expect(checkoutForm.or(blockedNotice).first()).toBeVisible();

  if (!(await checkoutForm.count())) {
    await expect(page.locator("#payment-element")).toHaveCount(0);
  }
});

test("a checkout link to an unknown product shows the stale-link notice", async ({
  page,
}) => {
  await page.goto("/payment?product=product-that-never-existed");

  await expect(page.getByText("Offer unavailable")).toBeVisible();
  await expect(page.getByRole("link", { name: "Browse courses" })).toBeVisible();
  await expect(page.locator('form input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator("#payment-element")).toHaveCount(0);
});

const assertCheckoutContexts = (
  contexts: Array<{ offerId: string | null; productId: string | null }>,
  productId: string,
  expectedOfferIds: string[],
) => {
  expect(contexts.map((context) => context.productId)).toEqual(
    expectedOfferIds.map(() => productId),
  );
  expect(
    contexts
      .map((context) => context.offerId)
      .filter((offerId): offerId is string => Boolean(offerId))
      .sort(),
  ).toEqual(expectedOfferIds);
};
