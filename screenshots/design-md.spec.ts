import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "../e2e/support/questionnaire";

test("the DESIGN.md report at every width", async ({ page }) => {
  await blockOtherHosts(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dev/editor/fixture/valid-studio");
  const panel = page.getByRole("region", { name: "Import Styles" });
  await panel.getByLabel("Choose DESIGN.md").setInputFiles({
    name: "DESIGN.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "## Colours\n- Primary: #ffff00\n## Fonts\n- Heading: Inter\n- Body: Evil Font\n## Spacing\n- Gap: 19px",
    ),
  });
  await expect(panel.getByText("Adjusted", { exact: true })).toBeVisible();
  await expect(panel).toHaveScreenshot("design-md-report.png", {
    animations: "disabled",
  });
});
