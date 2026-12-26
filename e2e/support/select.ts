import { expect, type Page } from "@playwright/test";

/**
 * Choose an option on a shadcn Select (UI4.1): open the combobox named by its
 * label, press the option, and wait until the combobox shows it. A native
 * `<select>` uses Playwright's `selectOption` instead.
 */
export async function chooseOption(
  page: Page,
  label: string | RegExp,
  option: string,
) {
  const combobox = page.getByRole("combobox", { name: label });
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(combobox).toHaveText(option);
}
