import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { brandPalette, siteSpecSchema } from "@/spec";

/**
 * P3.13: the theme switch in a real browser. A site with a dark palette is
 * rendered by the real renderer (the same function the export uses) and served
 * to the page from a route of the test, so it has a real origin (`localStorage`
 * works) and nothing else. Colour contrast is checked by axe in both themes.
 */

const colors = brandPalette({ brandColor: "#b45309" }, undefined, "both");
const raw = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests", "fixtures", "spec", "valid-studio.json"),
    "utf8",
  ),
) as { design: { tokens: Record<string, unknown> } };
raw.design.tokens = {
  ...raw.design.tokens,
  colors: colors.colors,
  darkColors: colors.darkColors,
};
const HTML = renderPageHtml(siteSpecSchema.parse(raw), "", {
  sectionCss: readSectionCss(),
});
const LIGHT = colors.colors.background;
const DARK = colors.darkColors!.background;

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

async function open(page: Page) {
  await page.route("**/theme-test", (route) =>
    route.fulfill({ contentType: "text/html", body: HTML }),
  );
  await page.goto("/theme-test");
}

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

const toggle = (page: Page) => page.getByRole("button", { name: "Dark Theme" });

test.describe("a device that prefers light", () => {
  test.use({ colorScheme: "light" });

  test("starts light, switches to dark and back, and remembers the choice", async ({
    page,
  }) => {
    await open(page);
    await expect(toggle(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      rgb(LIGHT),
    );

    await toggle(page).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("body")).toHaveCSS("background-color", rgb(DARK));
    expect(await axeViolations(page), "axe in the dark theme").toEqual([]);

    // The choice is kept: after a reload the page is dark at once.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", rgb(DARK));
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");

    await toggle(page).click();
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      rgb(LIGHT),
    );
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
    expect(await axeViolations(page), "axe in the light theme").toEqual([]);
  });

  test("works from the keyboard", async ({ page }) => {
    await open(page);
    await toggle(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("body")).toHaveCSS("background-color", rgb(DARK));
    await page.keyboard.press("Space");
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      rgb(LIGHT),
    );
  });

  test("shows the moon while light and the sun while dark, and is a large target", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator(".theme-toggle__moon")).toBeVisible();
    await expect(page.locator(".theme-toggle__sun")).toBeHidden();
    await toggle(page).click();
    await expect(page.locator(".theme-toggle__sun")).toBeVisible();
    await expect(page.locator(".theme-toggle__moon")).toBeHidden();
    const box = await toggle(page).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test("ignores a saved value that is not a theme", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "<b>"));
    await open(page);
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      rgb(LIGHT),
    );
  });
});

test.describe("a device that prefers dark", () => {
  test.use({ colorScheme: "dark" });

  test("starts dark with no saved choice, and the button agrees", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator("body")).toHaveCSS("background-color", rgb(DARK));
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await toggle(page).click();
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      rgb(LIGHT),
    );
  });
});

test.describe("without JavaScript", () => {
  test.use({ colorScheme: "dark", javaScriptEnabled: false });

  test("follows the device and shows no button that would do nothing", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator("body")).toHaveCSS("background-color", rgb(DARK));
    await expect(page.locator("[data-theme-toggle]")).toBeHidden();
  });
});
