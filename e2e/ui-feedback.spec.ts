import { expect, test, type Locator } from "@playwright/test";

test("dialog keyboard focus and Escape restore focus", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  const trigger = page.getByRole("button", { name: "Open Dialog" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Confirm action" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-slot", "dialog-content");
  await expect(dialog.getByText("Confirm action")).toHaveAttribute(
    "data-slot",
    "dialog-title",
  );
  await expect(dialog.getByText("Check the details.")).toHaveAttribute(
    "data-slot",
    "dialog-description",
  );
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("tooltip and toast work with a keyboard", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  await page.addStyleTag({ content: "*{transition:none!important}" });
  await expect(page.getByRole("button", { name: "Help" })).toHaveAttribute(
    "aria-describedby",
    /.+/,
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Help" })).toBeFocused();
  await expect(page.getByRole("tooltip")).toContainText("Helpful details");
  await expect(page.getByRole("tooltip")).toHaveAttribute(
    "data-slot",
    "tooltip-content",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await page.getByRole("button", { name: "Show Toast" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Changes saved")).toBeVisible();
  await expect(page.getByText("Changes saved")).toHaveAttribute(
    "data-slot",
    "toast-title",
  );
  await page.keyboard.press("F6");
  const focusedToast = page.locator("[data-slot=toast]");
  await expect(focusedToast).toBeFocused();
  const ringContrast = await focusedToast.evaluate((el) => {
    const ring =
      /((?:oklab|oklch|rgba?|color)\([^)]*\))\s+0px 0px 0px 3px/.exec(
        getComputedStyle(el).boxShadow,
      );
    if (!ring) return 0;
    const c = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    c.fillStyle = "white";
    c.fillRect(0, 0, 1, 1);
    c.fillStyle = ring[1];
    c.fillRect(0, 0, 1, 1);
    const lum = Array.from(c.getImageData(0, 0, 1, 1).data)
      .slice(0, 3)
      .map((v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      })
      .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    return 1.05 / (lum + 0.05);
  });
  expect(ringContrast).toBeGreaterThanOrEqual(3);
  await page.keyboard.press("Escape");
  await expect(page.getByText("Changes saved")).toBeHidden();
  await expect(page.getByRole("button", { name: "Show Toast" })).toBeFocused();
});

test("axe includes colour contrast in the preview and open overlays", async ({
  page,
}) => {
  await page.goto("/dev/ui-feedback");
  await page.addScriptTag({ path: require.resolve("axe-core") });
  // Overlays fade in with a CSS animation (not a transition), and axe measures
  // the colour it finds: mid-fade the text is part transparent. Wait for every
  // running animation that has an end to finish, so the settled state is the one that is checked.
  const check = async () => {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          // The skeleton's pulse never ends; only the ones that do are waited for.
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    return page.evaluate(async () =>
      (
        await (window as unknown as { axe: typeof import("axe-core") }).axe.run(
          document,
          {
            runOnly: {
              type: "tag",
              values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
            },
          },
        )
      ).violations.map((v) => v.id),
    );
  };
  expect(await check()).toEqual([]);
  await page.getByRole("button", { name: "Open Dialog" }).click();
  expect(await check()).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Help" }).hover();
  await expect(page.getByRole("tooltip")).toBeVisible();
  expect(await check()).toEqual([]);
  await page.getByRole("button", { name: "Show Toast" }).click();
  await expect(page.getByText("Changes saved")).toBeVisible();
  expect(await check()).toEqual([]);
});

const paintedTextContrast = (element: Locator) =>
  element.evaluate((el) => {
    const c = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    const paint = (color: string, under: number[]) => {
      c.fillStyle = `rgb(${under.join(",")})`;
      c.fillRect(0, 0, 1, 1);
      c.fillStyle = color;
      c.fillRect(0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    let bg = [255, 255, 255];
    const ancestors: Element[] = [];
    for (let parent: Element | null = el; parent; parent = parent.parentElement)
      ancestors.unshift(parent);
    for (const parent of ancestors)
      bg = paint(getComputedStyle(parent).backgroundColor, bg);
    const fg = paint(getComputedStyle(el).color, bg);
    const lum = (rgb: number[]) =>
      rgb
        .map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        })
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(bg), lum(fg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  });

test("painted text contrast meets 4.5 to 1", async ({ page }) => {
  await page.goto("/dev/ui-feedback");
  await page.addStyleTag({ content: "*{transition:none!important}" });
  const selectors = [
    "[data-slot=alert-title]",
    "[data-slot=alert-description]",
    "[data-slot=badge]",
  ];
  for (const selector of selectors) {
    const elements = page.locator(selector);
    for (let i = 0; i < (await elements.count()); i++) {
      const measure = () => paintedTextContrast(elements.nth(i));
      expect(
        await measure(),
        `${selector} ${i} at rest`,
      ).toBeGreaterThanOrEqual(4.5);
      if (selector === "[data-slot=badge]") {
        await elements.nth(i).hover();
        expect(
          await measure(),
          `${selector} ${i} on hover`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
  await page.getByRole("button", { name: "Open Dialog" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (const selector of [
    "[data-slot=dialog-title]",
    "[data-slot=dialog-description]",
  ]) {
    expect(
      await paintedTextContrast(page.locator(selector)),
    ).toBeGreaterThanOrEqual(4.5);
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Help" }).hover();
  await expect(page.getByRole("tooltip")).toBeVisible();
  expect(
    await paintedTextContrast(page.getByRole("tooltip")),
  ).toBeGreaterThanOrEqual(4.5);
  await page.getByRole("button", { name: "Show Toast" }).click();
  await expect(page.getByText("Changes saved")).toBeVisible();
  for (const selector of [
    "[data-slot=toast-title]",
    "[data-slot=toast-description]",
  ]) {
    expect(
      await paintedTextContrast(page.locator(selector)),
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("actionable destructive badge has a visible keyboard focus indicator", async ({
  page,
}) => {
  await page.goto("/dev/ui-feedback");
  await page.addStyleTag({ content: "*{transition:none!important}" });
  const badge = page.getByRole("link", { name: "Review Issue" });
  await expect(badge).toHaveAttribute("data-slot", "badge");
  await page.keyboard.press("Tab");
  await badge.focus();
  await expect(badge).toBeFocused();
  const contrast = await badge.evaluate((el) => {
    const style = getComputedStyle(el);
    const c = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    const paint = (color: string) => {
      c.fillStyle = "white";
      c.fillRect(0, 0, 1, 1);
      c.fillStyle = color;
      c.fillRect(0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    const lum = (rgb: number[]) =>
      rgb
        .map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        })
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ring =
      /((?:oklab|oklch|rgba?|color)\([^)]*\))\s+0px 0px 0px 3px/.exec(
        style.boxShadow,
      );
    const ratio = (color: string) => {
      const [hi, lo] = [lum(paint(color)), lum(paint("white"))].sort(
        (a, b) => b - a,
      );
      return (hi + 0.05) / (lo + 0.05);
    };
    return Math.max(ratio(style.borderTopColor), ring ? ratio(ring[1]) : 0);
  });
  expect(contrast).toBeGreaterThanOrEqual(3);
});
