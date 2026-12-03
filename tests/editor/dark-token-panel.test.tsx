import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { addDarkTheme, applyContrastFixes } from "@/editor/token-transforms";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P3.20a: the dark palette in the Design panel. A site with a dark theme has a
// second set of colour fields, checked against the dark background, with its
// own fixes; a site without one can get one, and lose it again.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const fixed = applyContrastFixes(studio);
const clean = fixed.ok ? fixed.spec : studio;
const added = addDarkTheme(clean);
const withDark: SiteSpec = added.ok ? added.spec : clean;

const shell = (spec: SiteSpec) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} />);
const panel = () => screen.getByRole("region", { name: "Design" });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const darkGroup = () =>
  within(panel()).getByRole("group", { name: "Dark theme colours" });
const darkHex = (name: string) =>
  within(darkGroup()).getByRole("textbox", {
    name: `${name} (dark theme)`,
  }) as HTMLInputElement;

const NAMES = [
  "Primary colour",
  "Secondary colour",
  "Background colour",
  "Text colour",
  "Success colour",
  "Warning colour",
  "Error colour",
  "Information colour",
];

describe("a site without a dark theme", () => {
  it("has no dark colours, and Add a Dark Theme adds a passing set and the switch", () => {
    shell(clean);
    expect(
      within(panel()).queryByRole("group", { name: "Dark theme colours" }),
    ).toBeNull();
    expect(srcdoc()).not.toContain(':root[data-theme="dark"] {');
    const add = within(panel()).getByRole("button", {
      name: "Add a Dark Theme",
    });
    fireEvent.click(add);
    expect(status()).toMatch(/dark theme added/i);
    for (const name of NAMES) {
      expect(darkHex(name).value).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(darkHex("Background colour").value).toBe(
      withDark.design.tokens.darkColors!.background,
    );
    expect(
      within(darkGroup()).getByText(/all colours have enough contrast/i),
    ).toBeTruthy();
    // The site now has the switch, so its stylesheet carries the dark palette.
    expect(srcdoc()).toContain(':root[data-theme="dark"] {');
  });
});

describe("a site with a dark theme", () => {
  it("edits a dark colour without touching the light one, and says so", () => {
    shell(withDark);
    const field = darkHex("Text colour");
    fireEvent.change(field, { target: { value: "#f0f0f0" } });
    expect(darkHex("Text colour").value).toBe("#f0f0f0");
    expect(
      (
        within(panel()).getByRole("textbox", {
          name: "Text colour",
        }) as HTMLInputElement
      ).value,
    ).toBe(clean.design.tokens.colors.text);
    expect(status()).toMatch(/Text colour \(dark theme\) changed to #f0f0f0/);
  });

  it("warns about a dark colour that is too faint on the dark background, and fixes only the dark ones", () => {
    shell(withDark);
    fireEvent.change(darkHex("Text colour"), {
      target: { value: "#333333" },
    });
    expect(
      within(darkGroup()).getByText(/1 colour has too little contrast/i),
    ).toBeTruthy();
    expect(
      darkHex("Text colour").getAttribute("aria-describedby"),
    ).toBeTruthy();
    fireEvent.click(
      within(darkGroup()).getByRole("button", {
        name: "Fix Every Dark Colour That Is Too Faint",
      }),
    );
    expect(darkHex("Text colour").value).not.toBe("#333333");
    expect(
      within(darkGroup()).getByText(/all colours have enough contrast/i),
    ).toBeTruthy();
  });

  it("Remove the Dark Theme takes the dark colours and the switch away", () => {
    shell(withDark);
    fireEvent.click(
      within(darkGroup()).getByRole("button", {
        name: "Remove the Dark Theme",
      }),
    );
    expect(status()).toMatch(/dark theme removed/i);
    expect(
      within(panel()).queryByRole("group", { name: "Dark theme colours" }),
    ).toBeNull();
    expect(srcdoc()).not.toContain(':root[data-theme="dark"] {');
  });

  it("passes axe with both sets of colours", async () => {
    const { container } = shell(withDark);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});
