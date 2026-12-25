import { expect, test } from "@playwright/test";

test("keyboard operates the controls", async ({ page }) => {
  await page.goto("/dev/ui-forms");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Notes")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Email", { exact: true }).first()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("checkbox", { name: "Agree to terms" }),
  ).toBeFocused();
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("checkbox", { name: "Agree to terms" }),
  ).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "Email" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Phone" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Colour" })).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("combobox", { name: "Colour" }),
  ).not.toContainText("Choose a colour");
});

test("axe includes colour contrast", async ({ page }) => {
  await page.goto("/dev/ui-forms");
  await page.addScriptTag({ path: require.resolve("axe-core") });
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    return (
      await axe.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        },
      })
    ).violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
  });
  expect(violations).toEqual([]);
  await page.getByRole("combobox", { name: "Colour" }).click();
  const openViolations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    return (
      await axe.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        },
      })
    ).violations.map((v) => v.id);
  });
  expect(openViolations).toEqual([]);
});

test("painted placeholder, border, error and focus meet contrast", async ({
  page,
}) => {
  await page.goto("/dev/ui-forms");
  await page.addStyleTag({ content: "*{transition:none!important}" });
  const measure = async (selector: string, pseudo?: string) =>
    page.locator(selector).evaluate((el, pseudo) => {
      const c = document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true })!;
      const rgb = (color: string, background = "white") => {
        c.fillStyle = background;
        c.fillRect(0, 0, 1, 1);
        c.fillStyle = color;
        c.fillRect(0, 0, 1, 1);
        return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const lum = (a: number[]) =>
        a
          .map((x) => {
            x /= 255;
            return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          })
          .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a: number[], b: number[]) => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      const style = getComputedStyle(el);
      const text = getComputedStyle(el, pseudo || null);
      const bg = rgb(style.backgroundColor);
      const bgCss = `rgb(${bg.join(",")})`;
      return {
        text: ratio(rgb(text.color, bgCss), bg),
        border: ratio(rgb(style.borderTopColor), rgb("white")),
      };
    }, pseudo);
  for (const selector of ["#name", "#notes", "#email"]) {
    expect(
      (await measure(selector, "::placeholder")).text,
    ).toBeGreaterThanOrEqual(4.5);
  }
  expect((await measure("#colour")).text).toBeGreaterThanOrEqual(4.5);
  for (const selector of [
    "#name",
    "#notes",
    "#agree",
    "#radio-phone",
    "#colour",
    "#email",
  ])
    expect((await measure(selector)).border).toBeGreaterThanOrEqual(3);
  expect((await measure("#email-error")).text).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press("Tab");
  expect((await measure("#name")).border).toBeGreaterThanOrEqual(3);
  for (const selector of [
    "#notes",
    "#email",
    "#agree",
    "#radio-phone",
    "#colour",
  ]) {
    await page.locator(selector).focus();
    expect((await measure(selector)).border).toBeGreaterThanOrEqual(3);
  }
});
