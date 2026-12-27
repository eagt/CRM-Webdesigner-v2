import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { applyContrastFixes } from "@/editor/token-transforms";
import { CURATED_FONTS } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";
import { chooseOn, isChecked, optionTexts } from "../helpers/shadcn";

// P4.5: the design panel, as a person uses it. Every control is a shadcn
// select or checkbox, or a text field; a valid choice reaches the draft and the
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
  within(panel()).getByRole("combobox", { name });
const hex = (name: string) =>
  within(panel()).getByRole("textbox", { name }) as HTMLInputElement;
/** Choose an option of one of the panel's selects, by its text. */
const choose = (name: string, option: string) => chooseOn(select(name), option);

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

  it("offers each scale exactly: six ratios, 16 to 24 px, the named steps", async () => {
    shell();
    const texts = (name: string) => optionTexts(select(name));
    expect(await texts("Heading scale")).toEqual([
      "Major second (1.125)",
      "Minor third (1.2)",
      "Major third (1.25)",
      "Perfect fourth (1.333)",
      "Augmented fourth (1.414)",
      "Perfect fifth (1.5)",
    ]);
    expect(await texts("Body text size")).toEqual(
      [16, 17, 18, 19, 20, 21, 22, 23, 24].map((px) => `${px} px`),
    );
    expect(await texts("Corners")).toEqual([
      "Square",
      "Slightly rounded",
      "Rounded",
      "Very rounded",
      "Pill",
    ]);
    expect(await texts("Shadows")).toEqual(["Flat", "Light", "Medium", "Deep"]);
    expect(await texts("Buttons")).toEqual(["Solid", "Outline", "Soft"]);
    expect(await texts("Motion")).toEqual(["None", "Subtle"]);
  });

  it("offers only curated fonts for each role", async () => {
    shell();
    const listed = new Set(CURATED_FONTS.map((font) => font.family));
    for (const name of ["Heading font", "Body font"]) {
      for (const text of await optionTexts(select(name))) {
        expect(listed.has(text)).toBe(true);
      }
    }
  });

  it("shows a font that is not on the list, so the select tells the truth", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "design", "tokens", "fonts", "body").family = "Zilla Slab";
    });
    shell(spec);
    expect(select("Body font").textContent).toBe(
      "Zilla Slab (not on the list)",
    );
  });
});

describe("a choice", () => {
  it("changes the preview at once, keeps focus, announces it and sets the template to custom", async () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "design").template = "essential";
      at(raw, "design", "tokens").radius = "md";
    });
    shell(spec);
    expect(screen.getByText("Template: Essential.")).toBeTruthy();
    const before = srcdoc();
    const corners = select("Corners");
    corners.focus();
    await chooseOn(corners, "Pill");
    expect(srcdoc()).not.toBe(before);
    expect(document.activeElement).toBe(corners);
    expect(corners.textContent).toBe("Pill");
    expect(status()).toContain("Corners changed to Pill.");
    expect(status()).toContain("Template changed to custom");
    expect(
      screen.getByText("Template: custom. The design was edited by hand."),
    ).toBeTruthy();
  });

  it("does not repeat the template note on the second change", async () => {
    shell(clean);
    await choose("Shadows", "Deep");
    await choose("Shadows", "Flat");
    expect(status()).toBe("Shadows changed to Flat.");
  });

  it("changes the type ratio and body size", async () => {
    shell();
    const before = srcdoc();
    await choose("Heading scale", "Perfect fifth (1.5)");
    await choose("Body text size", "22 px");
    expect(srcdoc()).not.toBe(before);
    expect(select("Heading scale").textContent).toBe("Perfect fifth (1.5)");
    expect(select("Body text size").textContent).toBe("22 px");
  });

  it("changes a font from the list, and a pairing sets both", async () => {
    shell();
    await choose("Heading font", "Lora");
    expect(select("Heading font").textContent).toBe("Lora");
    expect(srcdoc()).toContain("Lora");
    expect(select("Font pairing").textContent).toBe("Your own combination");
    const pairing = (await optionTexts(select("Font pairing"))).find((text) =>
      /Playfair Display with/.test(text),
    )!;
    await choose("Font pairing", pairing);
    expect(select("Heading font").textContent).toBe("Playfair Display");
    expect(status()).toContain("Font pairing changed to");
  });

  // UI4.7c: a native select sent a change event only for a new value, and so
  // does the shadcn Select, so "already set that way" cannot come from here.
  it("does nothing when the current choice is chosen again", async () => {
    shell();
    const before = srcdoc();
    await choose("Corners", select("Corners").textContent!);
    expect(status()).toBe("");
    expect(srcdoc()).toBe(before);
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
      isChecked(
        within(panel()).getByRole("checkbox", {
          name: "Headings grow with the screen width",
        }),
      ),
    ).toBe(true);
  });

  it("shows no warning with growing headings", () => {
    shell();
    expect(within(panel()).queryByText(/on every screen/)).toBeNull();
  });
});
