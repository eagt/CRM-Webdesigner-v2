import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * The editor's side panels in a real browser (layout needs one): a field never
 * sticks out of the box (fieldset) it is in. The Design panel's Fonts box once
 * had dropdowns wider than the box, because a select in a grid column sizes
 * the column to its longest option. Checked at the widths the editor is used
 * at, on the fixed-data editor (no server, no database).
 */

for (const width of [320, 390, 768, 1024, 1280]) {
  test(`at ${width}px every field of the Design panel stays inside its box`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await blockOtherHosts(page);
    await page.goto("/dev/editor/fixture/valid-studio");
    await expect(
      page.getByRole("heading", { level: 1, name: "Editing Studio North" }),
    ).toBeVisible();
    const design = page.getByRole("region", { name: "Design" });
    await expect(design).toBeVisible();

    const boxes = await design.locator("fieldset").all();
    expect(boxes.length).toBeGreaterThanOrEqual(3);
    for (const box of boxes) {
      const outer = await box.boundingBox();
      const name = await box.locator("legend").first().innerText();
      expect(outer, name).not.toBeNull();
      for (const control of await box
        .locator(
          "[role=combobox], input:not([type=hidden]):not([type=color]):not([aria-hidden])",
        )
        .all()) {
        const inner = await control.boundingBox();
        if (!inner) continue; // not shown (a hidden field)
        const label = (await control.getAttribute("id")) ?? "control";
        expect(inner.x, `${name}: ${label} left edge`).toBeGreaterThanOrEqual(
          outer!.x - 0.5,
        );
        expect(
          inner.x + inner.width,
          `${name}: ${label} right edge`,
        ).toBeLessThanOrEqual(outer!.x + outer!.width + 0.5);
      }
    }
  });
}
