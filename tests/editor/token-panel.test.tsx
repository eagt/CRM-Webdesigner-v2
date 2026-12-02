import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { applyContrastFixes } from "@/editor/token-transforms";
import { CURATED_FONTS } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.5: the design panel, as a person uses it. Every control is a native
// select, checkbox or text field; a valid choice reaches the draft and the
// preview at once, focus stays on the control, and what happened is announced.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
// The studio fixture has a colour that is a little too faint (its warning
// colour), so the contrast tests start from colours that all pass.
const fixed = applyContrastFixes(studio);
const clean = fixed.ok ? fixed.spec : studio;

const shell = (spec = studio) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} />);
const panel = () => screen.getByRole("region", { name: "Design" });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const select = (name: string) =>
  within(panel()).getByRole("combobox", { name }) as HTMLSelectElement;
const hex = (name: string) =>
  within(panel()).getByRole("textbox", { name }) as HTMLInputElement;
const choose = (el: HTMLElement, value: string) =>
  fireEvent.change(el, { target: { value } });

describe("the panel", () => {
  it("has labelled controls only and passes axe", async () => {
    const { container } = shell();
    expect(within(panel()).getAllByRole("combobox").length).toBeGreaterThan(7);
    for (const name of [
      "Primary colour",
      "Secondary colour",
      "Background colour",
      "Text colour",
      "Success colour",
      "Warning colour",
      "Error colour",
      "Information colour",
    ]) {
      expect(hex(name).value).toMatch(/^#[0-9a-f]{6}$/);
    }
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("offers each scale exactly: six ratios, 16 to 24 px, the named steps", () => {
    shell();
    const values = (name: string) =>
      [...select(name).options].map((option) => option.value);
    expect(values("Heading scale")).toEqual([
      "1.125",
      "1.2",
      "1.25",
      "1.333",
      "1.414",
      "1.5",
    ]);
    expect(values("Body text size")).toEqual([
      "16",
      "17",
      "18",
      "19",
      "20",
      "21",
      "22",
      "23",
      "24",
    ]);
    expect(values("Corners")).toEqual(["none", "sm", "md", "lg", "full"]);
    expect(values("Shadows")).toEqual(["none", "sm", "md", "lg"]);
    expect(values("Buttons")).toEqual(["solid", "outline", "soft"]);
    expect(values("Motion")).toEqual(["none", "subtle"]);
  });

  it("offers only curated fonts for each role", () => {
    shell();
    const listed = new Set(CURATED_FONTS.map((font) => font.family));
    for (const name of ["Heading font", "Body font"]) {
      for (const option of select(name).options) {
        expect(listed.has(option.value)).toBe(true);
      }
    }
  });

  it("shows a font that is not on the list, so the select tells the truth", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "design", "tokens", "fonts", "body").family = "Zilla Slab";
    });
    shell(spec);
    const body = select("Body font");
    expect(body.value).toBe("Zilla Slab");
    expect(body.selectedOptions[0].textContent).toBe(
      "Zilla Slab (not on the list)",
    );
  });
});

describe("a choice", () => {
  it("changes the preview at once, keeps focus, announces it and sets the template to custom", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "design").template = "essential";
      at(raw, "design", "tokens").radius = "md";
    });
    shell(spec);
    expect(screen.getByText("Template: Essential.")).toBeTruthy();
    const before = srcdoc();
    const corners = select("Corners");
    corners.focus();
    choose(corners, "full");
    expect(srcdoc()).not.toBe(before);
    expect(document.activeElement).toBe(corners);
    expect(corners.value).toBe("full");
    expect(status()).toContain("Corners changed to Pill.");
    expect(status()).toContain("Template changed to custom");
    expect(
      screen.getByText("Template: custom. The design was edited by hand."),
    ).toBeTruthy();
  });

  it("does not repeat the template note on the second change", () => {
    shell(clean);
    choose(select("Shadows"), "lg");
    choose(select("Shadows"), "none");
    expect(status()).toBe("Shadows changed to Flat.");
  });

  it("changes the type ratio and body size", () => {
    shell();
    const before = srcdoc();
    choose(select("Heading scale"), "1.5");
    choose(select("Body text size"), "22");
    expect(srcdoc()).not.toBe(before);
    expect(select("Heading scale").value).toBe("1.5");
    expect(select("Body text size").value).toBe("22");
  });

  it("changes a font from the list, and a pairing sets both", () => {
    shell();
    choose(select("Heading font"), "Lora");
    expect(select("Heading font").value).toBe("Lora");
    expect(srcdoc()).toContain("Lora");
    expect(select("Font pairing").selectedOptions[0].textContent).toBe(
      "Your own combination",
    );
    const pairing = [...select("Font pairing").options].find((o) =>
      /Playfair Display with/.test(o.textContent ?? ""),
    )!;
    choose(select("Font pairing"), pairing.value);
    expect(select("Heading font").value).toBe("Playfair Display");
    expect(status()).toContain("Font pairing changed to");
  });

  it("says when a choice is already set", () => {
    shell();
    const current = select("Corners").value;
    choose(select("Corners"), current);
    expect(status()).toBe("Corners: it is already set that way.");
  });
});

describe("colours", () => {
  it("commits a valid hex and keeps the last good colour while a half-typed one shows a problem", async () => {
    const { container } = shell();
    const primary = hex("Primary colour");
    primary.focus();
    fireEvent.change(primary, { target: { value: "#12" } });
    expect(primary.getAttribute("aria-invalid")).toBe("true");
    const message = within(panel()).getByText(
      "Enter a 6-digit hex colour such as #1d4ed8.",
    );
    expect(primary.getAttribute("aria-describedby")).toBe(
      message.parentElement!.id,
    );
    await expectNoA11yViolations(container, { page: true, iframes: false });
    const before = srcdoc();
    fireEvent.change(primary, { target: { value: "#0B6E4F" } });
    expect(primary.getAttribute("aria-invalid")).toBeNull();
    expect(srcdoc()).not.toBe(before);
    expect(srcdoc().toLowerCase()).toContain("#0b6e4f");
    expect(document.activeElement).toBe(primary);
    expect(status()).toContain("Primary colour changed to #0B6E4F.");
  });

  it("shows a contrast warning beside the colour, applies the suggestion, and the warning goes", async () => {
    const { container } = shell(clean);
    const primary = hex("Primary colour");
    fireEvent.change(primary, { target: { value: "#ffeb99" } });
    const message = primary.getAttribute("aria-describedby")!;
    expect(document.getElementById(message)!.textContent).toContain(
      "Primary colour #ffeb99",
    );
    expect(status()).toContain("too little contrast");
    await expectNoA11yViolations(container, { page: true, iframes: false });
    const apply = within(panel()).getByRole("button", {
      name: /^Set Primary Colour to #[0-9a-f]{6}$/,
    });
    fireEvent.click(apply);
    expect(hex("Primary colour").value).not.toBe("#ffeb99");
    expect(hex("Primary colour").getAttribute("aria-describedby")).toBeNull();
    expect(
      within(panel()).queryByRole("button", { name: /^Set Primary Colour to/ }),
    ).toBeNull();
  });

  it("fixes every failing colour at once, and the button goes when none fail", () => {
    shell(clean);
    fireEvent.change(hex("Primary colour"), { target: { value: "#ffeb99" } });
    fireEvent.change(hex("Secondary colour"), { target: { value: "#dddddd" } });
    expect(
      within(panel()).getByText("2 colours have too little contrast."),
    ).toBeTruthy();
    fireEvent.click(
      within(panel()).getByRole("button", {
        name: "Fix Every Colour That Is Too Faint",
      }),
    );
    expect(status()).toBe("2 colours fixed.");
    expect(
      within(panel()).getByText("All colours have enough contrast."),
    ).toBeTruthy();
    expect(
      within(panel()).queryByRole("button", {
        name: "Fix Every Colour That Is Too Faint",
      }),
    ).toBeNull();
  });

  it("makes a palette from the primary colour", () => {
    shell(clean);
    fireEvent.change(hex("Primary colour"), { target: { value: "#ffeb99" } });
    fireEvent.click(
      within(panel()).getByRole("button", {
        name: "Make a Palette from the Primary Colour",
      }),
    );
    expect(status()).toContain("Palette made from the primary colour.");
    expect(
      within(panel()).getByText("All colours have enough contrast."),
    ).toBeTruthy();
  });
});

describe("a large type scale that does not grow", () => {
  const restaurant = fixtureSpec("valid-restaurant");

  it("warns, ties the warning to the controls, and one button turns growing on", async () => {
    const { container } = shell(restaurant);
    const warning = within(panel()).getByText(/on every screen/);
    expect(select("Heading scale").getAttribute("aria-describedby")).toBe(
      warning.id,
    );
    expect(
      within(panel())
        .getByRole("checkbox", { name: "Headings grow with the screen width" })
        .getAttribute("aria-describedby"),
    ).toBe(warning.id);
    await expectNoA11yViolations(container, { page: true, iframes: false });
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Turn On Growing Headings" }),
    );
    expect(within(panel()).queryByText(/on every screen/)).toBeNull();
    expect(
      (
        within(panel()).getByRole("checkbox", {
          name: "Headings grow with the screen width",
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });

  it("shows no warning with growing headings", () => {
    shell();
    expect(within(panel()).queryByText(/on every screen/)).toBeNull();
  });
});
