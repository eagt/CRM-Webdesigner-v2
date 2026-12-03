import { expect, test, type Page } from "@playwright/test";
import {
  loadStyledSite,
  STYLED_FIXTURE,
} from "@/app/(site)/dev/site/styled-site";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { runThemeColour, sectionThemeColours } from "@/spec";

/**
 * P3.20a in a real browser: on a site with a dark theme, a section's own
 * colours and a word's own colour follow the switch, and the page passes axe
 * (colour contrast included) in both themes. Then the editor's preview shows
 * the same site in either theme. The site is `styled-themes`, drawn by the
 * real renderer (as the export does) and served from a route of the test, as in
 * `theme-switch.spec.ts`.
 */

const spec = loadStyledSite();
const HTML = renderPageHtml(spec, "", { sectionCss: readSectionCss() });
const { colors: light, darkColors } = spec.design.tokens;
const dark = darkColors!;
const home = spec.pages[0]!.sections;
const about = home.find((section) => section.id === "sec_home_about")!;
const hero = home.find((section) => section.id === "sec_home_hero")!;
const aboutText = sectionThemeColours(about.style, light, dark).text!;
const [coloured, highlighted] = hero.textStyles!.heading!;
const colouredWord = runThemeColour(coloured!, hero.style, light, dark)!;
const highlightedWord = runThemeColour(highlighted!, hero.style, light, dark)!;

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core") });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    const results = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    }));
  });
}

test.use({ colorScheme: "light" });

test("styled sections and words switch with the theme, and read well in both", async ({
  page,
}) => {
  expect(aboutText.dark).not.toBe(aboutText.light);
  expect(colouredWord.dark).not.toBe(colouredWord.light);

  await page.route("**/styled-themes-test", (route) =>
    route.fulfill({ contentType: "text/html", body: HTML }),
  );
  await page.goto("/styled-themes-test");
  const styled = page.locator("[data-section-style]");
  const words = page.locator("[data-text-run]");
  const check = async (theme: "light" | "dark") => {
    await expect(styled.nth(0)).toHaveCSS("color", rgb(aboutText[theme]));
    // The section with its own background is the same in both themes.
    await expect(styled.nth(1)).toHaveCSS("background-color", rgb("#fff4d6"));
    await expect(words.nth(0)).toHaveCSS("color", rgb(colouredWord[theme]));
    await expect(words.nth(1)).toHaveCSS("color", rgb(highlightedWord[theme]));
    expect(await axeViolations(page)).toEqual([]);
  };

  await check("light");
  await page.getByRole("button", { name: "Dark Theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await check("dark");
});

test("the editor's preview shows the site in the dark theme", async ({
  page,
}) => {
  await page.goto(`/dev/editor/fixture/${STYLED_FIXTURE}`);
  const toggle = page.getByRole("button", { name: "Show the Dark Theme" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const frame = page.frameLocator("iframe[title^='Preview of the']");
  await expect(frame.locator("body")).toHaveCSS(
    "background-color",
    rgb(light.background),
  );

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(frame.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(frame.locator("body")).toHaveCSS(
    "background-color",
    rgb(dark.background),
  );
  await expect(frame.locator("[data-section-style]").first()).toHaveCSS(
    "color",
    rgb(aboutText.dark),
  );
});
