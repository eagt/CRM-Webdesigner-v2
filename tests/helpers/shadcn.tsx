import { act, fireEvent, screen } from "@testing-library/react";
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
 */
export function expectNoOldClasses(
  container: HTMLElement,
  ...modules: Record<string, string>[]
) {
  const old = new Set(modules.flatMap((module) => Object.values(module)));
  const found = [...container.querySelectorAll("[class]")]
    .map((node) => node.getAttribute("class") ?? "")
    .filter((value) => value.split(/\s+/).some((name) => old.has(name)));
  expect(found).toEqual([]);
}
