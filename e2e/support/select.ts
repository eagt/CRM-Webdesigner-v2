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

/**
 * Like `chooseOption`, for a Select found inside `scope` when its label is not
 * unique on the page (UI4.7c: "Heading font" is in the Design panel and in a
 * section's style box). The options are in a popup on the page.
 */
export async function chooseOptionIn(
  page: Page,
  scope: Pick<Page, "getByRole">,
  label: string | RegExp,
  option: string,
) {
  const combobox = scope.getByRole("combobox", { name: label });
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(combobox).toHaveText(option);
}

/**
 * Choose a shadcn Select option by its position (0 is the first), for a list
 * whose labels depend on the site (UI4.6: the comment box's sections). The
 * combobox is looked up in `scope`; the options are in a popup on the page.
 */
export async function chooseOptionAt(
  page: Page,
  scope: Pick<Page, "getByRole">,
  label: string | RegExp,
  index: number,
) {
  const combobox = scope.getByRole("combobox", { name: label });
  await combobox.click();
  const option = page.getByRole("option").nth(index);
  const text = (await option.textContent())?.trim() ?? "";
  await option.click();
  await expect(combobox).toContainText(text);
}
