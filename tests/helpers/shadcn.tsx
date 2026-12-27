import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect } from "vitest";

/**
 * Helpers for the shadcn controls in component tests (jsdom). Shared by the
 * auth, admin and questionnaire tests (moved here the third time it was
 * needed, UI4.4).
 */

/** Open a shadcn Select by its label and choose an option by its text. */
export async function choose(label: string | RegExp, option: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("combobox", { name: label }));
  });
  // The listbox is in a popup jsdom treats as hidden; find it anyway.
  const item = screen
    .getAllByRole("option", { hidden: true })
    .find((node) => node.textContent === option);
  expect(item, `option "${option}"`).toBeTruthy();
  await act(async () => {
    fireEvent.click(item!);
  });
}

/** A shadcn Checkbox or Radio is a button with `aria-checked`. */
export function isChecked(control: HTMLElement): boolean {
  return control.getAttribute("aria-checked") === "true";
}

/** The slot a shadcn part carries (`data-slot`). */
export const slot = (node: Element | null) => node?.getAttribute("data-slot");

/**
 * No class of the given CSS modules is left on the page (UI4.4b: checked
 * against each module's real class names, so a rename cannot hide one).
 *
 * UI4.7c: in Vitest a CSS module is a proxy whose keys cannot be listed
 * (`Object.values` is empty), so until then this found nothing. A module class
 * is written `_<name>_<hash>`; a class on the page is an old one when the
 * module gives that same class for `<name>`. Plain objects are still read by
 * their values.
 */
export function expectNoOldClasses(
  container: HTMLElement,
  ...modules: Record<string, string>[]
) {
  const listed = new Set(modules.flatMap((module) => Object.values(module)));
  const isOld = (name: string) => {
    if (listed.has(name)) return true;
    const key = /^_(.+)_[0-9a-z]+$/i.exec(name)?.[1];
    return key !== undefined && modules.some((module) => module[key] === name);
  };
  const found = [...container.querySelectorAll("[class]")]
    .map((node) => node.getAttribute("class") ?? "")
    .filter((value) => value.split(/\s+/).some(isOld));
  expect(found).toEqual([]);
}

/**
 * The options of the Select whose trigger was just opened. An open trigger names
 * its popup in `aria-controls`; a closed Select keeps its options mounted, so
 * on a page with several Selects only that popup is read (UI4.7c). Without
 * `aria-controls`, the options that were not on the page before count.
 */
function openedOptions(trigger: HTMLElement, before: Set<HTMLElement>) {
  const popup = document.getElementById(
    trigger.getAttribute("aria-controls") ?? "",
  );
  const options = popup
    ? within(popup).queryAllByRole("option", { hidden: true })
    : [];
  return options.length > 0
    ? options
    : screen
        .getAllByRole("option", { hidden: true })
        .filter((node) => !before.has(node));
}

/**
 * The texts of a shadcn Select's options: open it, read them, and close it
 * again (UI4.7b).
 */
export async function optionTexts(trigger: HTMLElement): Promise<string[]> {
  const before = new Set(screen.queryAllByRole("option", { hidden: true }));
  await act(async () => {
    fireEvent.click(trigger);
  });
  const texts = openedOptions(trigger, before).map(
    (node) => node.textContent ?? "",
  );
  await act(async () => {
    fireEvent.keyDown(trigger, { key: "Escape" });
  });
  return texts;
}

/** Choose an option on a Select whose trigger you already hold (several Selects share a label). */
export async function chooseOn(trigger: HTMLElement, option: string) {
  const before = new Set(screen.queryAllByRole("option", { hidden: true }));
  await act(async () => {
    fireEvent.click(trigger);
  });
  const item = openedOptions(trigger, before).find(
    (node) => node.textContent === option,
  );
  expect(item, `option "${option}"`).toBeTruthy();
  await act(async () => {
    fireEvent.click(item!);
  });
}

/** Like `choose`, for a Select found inside `scope` when the label is not unique on the page. */
export function chooseWithin(
  scope: HTMLElement,
  label: string | RegExp,
  option: string,
) {
  return chooseOn(within(scope).getByRole("combobox", { name: label }), option);
}
