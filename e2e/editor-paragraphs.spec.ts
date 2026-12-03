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
