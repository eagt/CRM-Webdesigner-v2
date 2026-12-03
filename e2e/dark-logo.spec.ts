import { expect, test, type Page } from "@playwright/test";
import {
  DARK_LOGO_FIXTURE,
  DARK_LOGO_URLS,
  loadDarkLogoSite,
} from "@/app/(site)/dev/site/dark-logo-site";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";

/**
 * P3.21 in a real browser: a site with a logo for each theme shows the main
 * logo in the light theme and the dark logo in the dark one, following the
 * switch and, with no saved choice, the device. Only the stylesheet does it:
 * the same holds with JavaScript off. Then the editor's preview shows each
 * logo with "Show the Dark Theme". The page is drawn by the real renderer (as
 * the export does) and served from a route of the test, as in
 * `theme-switch.spec.ts`; the two pictures are answered by the test.
 */

const HTML = renderPageHtml(loadDarkLogoSite(), "", {
  sectionCss: readSectionCss(),
});

const picture = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160"><rect width="480" height="160" fill="${fill}"/></svg>`;

async function answerLogos(page: Page) {
  await page.route("https://images.studionorth.example/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: picture(
        route.request().url() === DARK_LOGO_URLS.dark ? "#ffffff" : "#1f2937",
      ),
    }),
  );
}

async function open(page: Page) {
  await answerLogos(page);
  await page.route("**/dark-logo-test", (route) =>
    route.fulfill({ contentType: "text/html", body: HTML }),
  );
  await page.goto("/dark-logo-test");
}

const header = (page: Page) => page.locator(".site-header__name");
const lightLogo = (page: Page) =>
  header(page).locator(`img[src="${DARK_LOGO_URLS.light}"]`);
const darkLogo = (page: Page) =>
  header(page).locator(`img[src="${DARK_LOGO_URLS.dark}"]`);

async function expectShown(page: Page, theme: "light" | "dark") {
  await expect(
    theme === "light" ? lightLogo(page) : darkLogo(page),
  ).toBeVisible();
  await expect(
    theme === "light" ? darkLogo(page) : lightLogo(page),
  ).toBeHidden();
}

test.describe("with a light device", () => {
  test.use({ colorScheme: "light" });

  test("the switch shows the dark logo in the dark theme and the main logo again in the light one", async ({
    page,
  }) => {
    await open(page);
    await expectShown(page, "light");
    const toggle = page.getByRole("button", { name: "Dark Theme" });
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expectShown(page, "dark");
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expectShown(page, "light");
    // The header link's name is still the site's name, with either picture.
    await expect(header(page)).toHaveAccessibleName("Studio North");
  });

  test("a saved dark choice shows the dark logo from the first paint", async ({
    page,
  }) => {
    await open(page);
    await page.getByRole("button", { name: "Dark Theme" }).click();
    await page.reload();
    await expectShown(page, "dark");
  });
});

test.describe("with a dark device and no saved choice", () => {
  test.use({ colorScheme: "dark" });

  test("the dark logo shows, and choosing light brings the main logo back", async ({
    page,
  }) => {
    await open(page);
    await expectShown(page, "dark");
    await page.getByRole("button", { name: "Dark Theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expectShown(page, "light");
  });
});

test.describe("with JavaScript off", () => {
  test.use({ javaScriptEnabled: false, colorScheme: "dark" });

  test("the device's preference still picks the logo: no script is needed", async ({
    page,
  }) => {
    await open(page);
    await expectShown(page, "dark");
  });
});

test("the editor's preview shows each logo with Show the Dark Theme", async ({
  page,
}) => {
  await answerLogos(page);
  await page.goto(`/dev/editor/fixture/${DARK_LOGO_FIXTURE}`);
  const frame = page.frameLocator("iframe[title^='Preview of the']");
  const inFrame = (url: string) =>
    frame.locator(`.site-header__name img[src="${url}"]`);
  await expect(inFrame(DARK_LOGO_URLS.light)).toBeVisible();
  await expect(inFrame(DARK_LOGO_URLS.dark)).toBeHidden();

  await page.getByRole("button", { name: "Show the Dark Theme" }).click();
  await expect(frame.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(inFrame(DARK_LOGO_URLS.dark)).toBeVisible();
  await expect(inFrame(DARK_LOGO_URLS.light)).toBeHidden();

  // The Logo panel says the site has a dark logo.
  const panel = page.getByRole("region", { name: "Logo" });
  await expect(
    panel.getByRole("checkbox", { name: "Logo Dark site" }),
  ).toBeChecked();
  await expect(
    panel.getByText("Dark logo: Studio North logo white"),
  ).toBeVisible();
});
