import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P3.16 in the editor: choose a section, change its own look in its panel; the
// draft and the preview change at once, one undo step each, and nothing is
// saved until the person saves.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const shell = () =>
  render(<EditorShell spec={studio} sectionCss={sectionCss} />);

const region = () => screen.getByRole("region", { name: /^Sections on/ });
const pick = (row: number) =>
  fireEvent.click(
    within(region()).getAllByRole("listitem")[row]!.querySelector("button")!,
  );
const box = () => screen.getByRole("group", { name: /Style of this section/ });
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const status = () => screen.getAllByRole("status")[0]?.textContent ?? "";
/** The preview's page, to look for elements (the stylesheet names the classes too). */
const page = () => new DOMParser().parseFromString(srcdoc(), "text/html");
const styledCount = () =>
  page().querySelectorAll("[data-section-style]").length;

describe("the style box in the section panel", () => {
  it("is there only once a section is chosen, and names it", () => {
    shell();
    expect(
      screen.queryByRole("group", { name: /Style of this section/ }),
    ).toBeNull();
    pick(0);
    expect(box().textContent).toContain("Top banner");
  });

  it("changes the preview at once, and says so", () => {
    shell();
    pick(0);
    expect(styledCount()).toBe(0);
    fireEvent.change(within(box()).getByLabelText("Heading size"), {
      target: { value: "4xl" },
    });
    expect(page().querySelector(".section-style--heading-4xl")).not.toBeNull();
    expect(status()).toMatch(/Style of the Top banner section changed/);
  });

  it("sets colours and fonts, and only the chosen section changes", () => {
    shell();
    pick(0);
    fireEvent.change(
      within(box()).getByRole("textbox", { name: "Background colour" }),
      { target: { value: "#0b1f2a" } },
    );
    fireEvent.change(within(box()).getByLabelText("Heading font"), {
      target: { value: "Lora" },
    });
    const html = srcdoc();
    expect(html).toContain("--color-background:#0b1f2a");
    expect(html).toContain("Lora");
    expect(styledCount()).toBe(1);
  });

  it("is one undo step per change, and undo takes it back", () => {
    shell();
    pick(0);
    fireEvent.change(within(box()).getByLabelText("Heading size"), {
      target: { value: "4xl" },
    });
    fireEvent.change(within(box()).getByLabelText("Text size"), {
      target: { value: "lg" },
    });
    expect(page().querySelector(".section-style--body-lg")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo Last Change" }));
    expect(page().querySelector(".section-style--body-lg")).toBeNull();
    expect(page().querySelector(".section-style--heading-4xl")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo Last Change" }));
    expect(styledCount()).toBe(0);
  });

  it("goes back to the site's design with Reset to Site Style", () => {
    shell();
    pick(0);
    fireEvent.change(within(box()).getByLabelText("Heading size"), {
      target: { value: "4xl" },
    });
    fireEvent.click(
      within(box()).getByRole("button", { name: "Reset to Site Style" }),
    );
    expect(srcdoc()).not.toContain("data-section-style");
    expect(status()).toMatch(/follows the site's design again/);
  });

  it("keeps each section's own style when another section is chosen and chosen again", () => {
    shell();
    pick(0);
    fireEvent.change(within(box()).getByLabelText("Heading size"), {
      target: { value: "3xl" },
    });
    pick(1);
    expect(
      (within(box()).getByLabelText("Heading size") as HTMLSelectElement).value,
    ).toBe("");
    pick(0);
    expect(
      (within(box()).getByLabelText("Heading size") as HTMLSelectElement).value,
    ).toBe("3xl");
  });

  it("has no accessibility violations", async () => {
    const { container } = shell();
    pick(0);
    await expectNoA11yViolations(container, { iframes: false });
  });
});
