import { expect, test, type Locator } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * P3.20b in a real browser: a paragraph of a long text is typed in on the
 * preview, Enter starts a new paragraph, Ctrl+Enter finishes, and the preview
 * (drawn again from the changed spec) shows three paragraphs. A one-line
 * heading still finishes on Enter. The fixed-data editor: no server, no
 * database.
 */

/** The caret at the end of the text (End does not move it on macOS). */
const caretAtEnd = (element: Locator) =>
  element.evaluate((node) => {
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = node.ownerDocument.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });

const FIRST = "We started in 2014 in a shared office above a bakery.";
const SECOND = "Today we work with founders, charities and museums.";

test("typing in a paragraph: Enter starts a new one, Ctrl+Enter finishes", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const second = preview.locator("p", { hasText: SECOND });
  await second.click();
  await expect(second).toHaveAttribute("contenteditable", "plaintext-only");
  await caretAtEnd(second);
  await page.keyboard.type(" And shops.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("A third paragraph.");
  await page.keyboard.press("Control+Enter");

  const paragraphs = preview
    .locator("section", { has: preview.locator("p", { hasText: FIRST }) })
    .locator("p.section-text");
  await expect(paragraphs).toHaveText([
    FIRST,
    `${SECOND} And shops.`,
    "A third paragraph.",
  ]);
});

test("a heading still finishes on Enter", async ({ page }) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const heading = preview.getByRole("heading", { level: 1 });
  await heading.click();
  await caretAtEnd(heading);
  await page.keyboard.type(" now");
  await page.keyboard.press("Enter");
  await expect(heading).not.toHaveAttribute("contenteditable");
  await expect(heading).toHaveText("Design that gets remembered now");
});

test("text typed on the preview shows in the panel at once, and back", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const heading = preview.getByRole("heading", { level: 1 });
  const before = (await heading.textContent())!;
  const field = page
    .getByRole("complementary", { name: "Edit panels" })
    .getByRole("textbox", { name: /^Heading\b/ });

  await heading.click();
  await expect(heading).toHaveAttribute("contenteditable", "plaintext-only");
  await caretAtEnd(heading);
  // Letter by letter, the caret staying where it is, and not finished.
  await page.keyboard.type(" and yours");
  await expect(field).toHaveValue(`${before} and yours`);
  await expect(heading).toHaveAttribute("contenteditable", "plaintext-only");

  await field.fill("From the panel");
  await expect(heading).toHaveText("From the panel");
});

test("typing in the panel does not reload or move the preview", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const frame = page.locator('iframe[title^="Preview of the"]');
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  const second = preview.locator("p", { hasText: SECOND });
  await second.click();
  const root = preview.locator("html");
  // Every reload of the frame is counted.
  await frame.evaluate((node: HTMLIFrameElement & { loads?: number }) => {
    node.loads = 0;
    node.addEventListener("load", () => (node.loads = node.loads! + 1));
  });
  // A place part way down the page.
  const place = await root.evaluate((node) => {
    const view = node.ownerDocument.defaultView!;
    view.scrollBy(0, 120);
    return view.scrollY;
  });
  const field = page
    .getByRole("complementary", { name: "Edit panels" })
    .getByRole("textbox", { name: /^Heading\b/ });
  // A change that keeps the heading on one line, so nothing else moves.
  const typed = `${(await field.inputValue()).slice(0, -1)}z`;
  expect(typed).not.toBe(await field.inputValue());
  await field.fill(typed);

  await expect(preview.getByRole("heading", { name: typed })).toBeAttached();
  // Time for a reload, if one had been started, to finish.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  expect(
    await frame.evaluate(
      (node: HTMLIFrameElement & { loads?: number }) => node.loads,
    ),
  ).toBe(0);
  expect(
    await root.evaluate((node) => node.ownerDocument.defaultView!.scrollY),
  ).toBe(place);
});
