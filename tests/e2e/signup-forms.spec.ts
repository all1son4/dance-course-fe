import { expect, type Page, test } from "@playwright/test";

/**
 * The site's own sign-up forms on a live deployment, read-only: nothing is
 * submitted and nothing in the admin is changed. The specs adapt to what Anna
 * has open right now, so they hold whether a form is open, closed or absent.
 */

const NO_SUCH_FORM = "/signup/e2e-no-such-form";
const ANY_ID = "00000000-0000-4000-8000-000000000000";

/**
 * A sign-up link the site gave answers with the questionnaire, or with «Sign-up
 * is closed» / «No places left» when the round closed or filled up within the
 * cards' 30-second cache.
 */
const expectSignupPage = async (page: Page, href: string) => {
  const response = await page.goto(href);
  expect(response?.status(), href).toBe(200);
  await expect(
    page.getByRole("heading", {
      name: /^(Sign-up form|Sign-up is closed|No places left)$/u,
    }),
  ).toBeVisible();
};

test("[BEH-FORMS-01] an unknown sign-up address is not found, with or without a preview key", async ({
  page,
}) => {
  for (const path of [NO_SUCH_FORM, `${NO_SUCH_FORM}?preview=1.forged`]) {
    const response = await page.request.get(path);

    expect(response.status(), path).toBe(404);
  }
});

test("[BEH-FORMS-02] the forms admin API answers only a signed-in admin", async ({
  request,
}) => {
  for (const path of [
    "/admin/api/signup-forms",
    `/admin/api/signup-forms/${ANY_ID}`,
    `/admin/api/signup-forms/${ANY_ID}/answers`,
    `/admin/api/signup-forms/${ANY_ID}/answers?format=csv`,
  ]) {
    const response = await request.get(path);

    expect(response.status(), path).toBe(401);
  }
});

test("[BEH-FORMS-03] offline cards lead to a site form, the old Google form, or an inactive «Sign-up closed» / «No places left»", async ({
  page,
}) => {
  await page.goto("/offline");

  const joinLinks = page.getByRole("link", { name: /^Join — /u });
  const hrefs = await joinLinks.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href") ?? ""),
  );

  for (const href of hrefs) {
    expect(
      href.startsWith("/signup/") ||
        /^https:\/\/(docs\.google\.com\/forms|forms\.gle)\//u.test(href),
      href,
    ).toBe(true);
  }

  const closedButtons = page.getByRole("button", {
    name: /^(Sign-up closed|No places left) — /u,
  });
  for (const button of await closedButtons.all()) {
    await expect(button).toBeDisabled();
  }

  for (const href of hrefs.filter((candidate) => candidate.startsWith("/signup/"))) {
    await expectSignupPage(page, href);
  }
});
