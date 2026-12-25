import { expect, test, type Page } from "@playwright/test";

/**
 * UI1.4: the Button from `src/components/ui`, on the `/dev/ui-button` preview
 * (only with `ENABLE_DEV_PREVIEWS=true`; see `src/app/dev-previews.ts`). It
 * proves the setup end to end in the production build:
 *
 * - the page is prerendered with `cacheComponents` (served from the build,
 *   not rendered per request);
 * - the Button works with the real keyboard after hydration (Enter and Space);
 * - axe, with colour contrast, finds nothing in a real browser.
 *
 * - painted contrast of every variant at rest, on hover and with focus: the
 *   text against its own background (4.5:1) and the focus indicator against the
 *   page (3:1). A disabled control is exempt from WCAG contrast; its numbers are
 *   recorded in `docs/plans/shadcn-ui-migration.md` (UI1.4).
 */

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
    return results.violations.map((v) => `${v.id}: ${v.nodes.length}`);
  });
}

test("the page is prerendered, not rendered per request", async ({
  request,
}) => {
  const response = await request.get("/dev/ui-button");
  expect(response.status()).toBe(200);
  // Next marks a page it made at build time and serves from its cache. (The
  // header can be sent twice; Playwright joins the copies with a comma.)
  expect(response.headers()["x-nextjs-prerender"]).toContain("1");
  expect(response.headers()["x-nextjs-cache"]).toBe("HIT");
});

test("Enter and Space press the button once each, after hydration", async ({
  page,
}) => {
  await page.goto("/dev/ui-button");
  const count = page.getByRole("button", { name: "Count Clicks" });
  const status = page.getByRole("status");
  await expect(status).toHaveText("Clicked 0 times");
  await count.focus();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Clicked 1 time");
  await page.keyboard.press("Space");
  await expect(status).toHaveText("Clicked 2 times");
  await count.click();
  await expect(status).toHaveText("Clicked 3 times");
});

test("a disabled button cannot be pressed", async ({ page }) => {
  await page.goto("/dev/ui-button");
  const disabled = page.getByRole("button", { name: "Disabled Button" });
  await expect(disabled).toBeDisabled();
  await disabled.click({ force: true });
  await expect(page.getByRole("status")).toHaveText("Clicked 0 times");
});

test("axe finds no violation, colour contrast included", async ({ page }) => {
  await page.goto("/dev/ui-button");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

const VARIANTS = [
  "default",
  "outline",
  "secondary",
  "ghost",
  "destructive",
  "link",
] as const;

/**
 * What the browser paints for one button: colours resolved to sRGB on a canvas
 * (so `oklch`, `color-mix` and alpha all come out as the pixels), the button's
 * opacity blended in, and WCAG contrast ratios. The page background is white.
 */
async function measure(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", {
      colorSpace: "srgb",
      willReadFrequently: true,
    })!;
    type Rgb = [number, number, number];
    const white: Rgb = [255, 255, 255];
    const over = (color: string, under: Rgb): Rgb => {
      ctx.fillStyle = `rgb(${under.join(",")})`;
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    const luminance = (c: Rgb) => {
      const f = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: Rgb, b: Rgb) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const mix = (a: Rgb, t: number): Rgb =>
      a.map((v, i) => v * t + white[i] * (1 - t)) as Rgb;

    const cs = getComputedStyle(el);
    const opacity = Number(cs.opacity);
    let bg = over(cs.backgroundColor, white);
    let text = over(cs.color, bg);
    let border = over(cs.borderTopColor, white);
    const spread =
      /((?:oklab|oklch|rgba?|color)\([^)]*\))\s+0px 0px 0px 3px/.exec(
        cs.boxShadow,
      );
    let ring = spread ? over(spread[1], white) : null;
    if (opacity < 1) {
      bg = mix(bg, opacity);
      text = mix(text, opacity);
      border = mix(border, opacity);
      if (ring) ring = mix(ring, opacity);
    }
    return {
      text: ratio(text, bg),
      border: ratio(border, white),
      ring: ring ? ratio(ring, white) : 0,
    };
  });
}

test.describe("painted contrast of the Button's states", () => {
  const button = (i: number) => `#variants + div > button:nth-child(${i + 1})`;

  test.beforeEach(async ({ page }) => {
    await page.goto("/dev/ui-button");
    // No transition in flight when the colours are read.
    await page.addStyleTag({ content: "*{transition:none!important}" });
  });

  VARIANTS.forEach((variant, i) => {
    test(`${variant}: text is 4.5:1 at rest and on hover`, async ({ page }) => {
      expect((await measure(page, button(i))).text).toBeGreaterThanOrEqual(4.5);
      await page.locator(button(i)).hover();
      expect((await measure(page, button(i))).text).toBeGreaterThanOrEqual(4.5);
    });

    test(`${variant}: the focus indicator is 3:1 and the text 4.5:1`, async ({
      page,
    }) => {
      for (let n = 0; n <= i; n++) await page.keyboard.press("Tab");
      await expect(page.locator(button(i))).toBeFocused();
      const painted = await measure(page, button(i));
      expect(painted.text).toBeGreaterThanOrEqual(4.5);
      expect(Math.max(painted.border, painted.ring)).toBeGreaterThanOrEqual(3);
    });
  });
});
