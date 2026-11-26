import { expect, test } from "@playwright/test";

// P2.8: a fixture spec rendered by the site renderer (`/dev/site/<fixture>/<slug>`),
// built at `next build` time with no server calls per request.

test("a fixture page renders from its spec, with the spec's language and title", async ({
  page,
}) => {
  await page.goto("/dev/site/valid-studio");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await expect(page).toHaveTitle(
    "Brand design for ambitious teams · Studio North",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

test("the section and token stylesheets are applied", async ({ page }) => {
  await page.goto("/dev/site/valid-studio");
  // --color-background of the fixture is #f8fafc: the token stylesheet reached the page.
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(248, 250, 252)",
  );
  // A section rule (the sections' own stylesheet) applies: the hero is a block of its own.
  const padding = await page
    .locator("section.hero")
    .first()
    .evaluate((el) => getComputedStyle(el).paddingTop);
  expect(parseFloat(padding)).toBeGreaterThan(0);
});

test("navigation links reach the other pages of the spec", async ({ page }) => {
  await page.goto("/dev/site/valid-studio");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Services" })
    .click();
  await expect(page).toHaveURL(/\/dev\/site\/valid-studio\/services$/);
  await expect(
    page.getByRole("link", { name: "Services" }).first(),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
});

test("a nested page and a hidden footer", async ({ page }) => {
  await page.goto("/dev/site/valid-restaurant/visit/find-us");
  await expect(page.getByRole("main")).toBeVisible();
  await page.goto("/dev/site/valid-studio/contact");
  // The contact page's footer section has visible: false.
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
});

test("a fixture or page that does not exist is a 404", async ({ page }) => {
  expect((await page.goto("/dev/site/valid-nope"))?.status()).toBe(404);
  expect((await page.goto("/dev/site/valid-studio/nope"))?.status()).toBe(404);
});

test("the page is kept out of search engines", async ({ page }) => {
  await page.goto("/dev/site/valid-small");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
});
