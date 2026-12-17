import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";

/** X.13 in a real browser, on the fixed-data editor (no server, no database). */

test("add a privacy page in the editor and see it in the preview", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto("/dev/editor/fixture/valid-studio");
  const pages = page.getByRole("navigation", { name: "Pages" });
  await pages.getByRole("button", { name: "Add a Page" }).click();
  await pages.getByLabel("Title").fill("Privacy Notice");
  await expect(pages.getByLabel("Address")).toHaveValue("privacy-notice");
  await pages.getByLabel("Text").fill("We keep your name.\nWe do not sell it.");
  await pages.getByLabel("Link it from the footer menu").check();
  await pages.getByRole("button", { name: "Add Page" }).click();

  await expect(
    pages.getByRole("button", { name: /Privacy Notice.*privacy-notice/ }),
  ).toHaveAttribute("aria-current", "page");
  const preview = page.frameLocator('iframe[title^="Preview of the"]');
  await expect(
    preview.getByRole("heading", { name: "Privacy Notice" }),
  ).toBeVisible();
  await expect(preview.getByText("We do not sell it.")).toBeVisible();
  await expect(
    preview
      .getByRole("contentinfo")
      .getByRole("link", { name: "Privacy Notice" }),
  ).toBeVisible();
});
