import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { isLibraryType } from "@/editor/section-starter";
import { SECTION_TYPE_LABEL, UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P8.1: every new section type can be added from the library and its text
// edited in the form, with the change in the preview at once. Each part of
// P8.1 adds its types to this list.
const NEW_TYPES = [
  "features",
  "cta",
  "testimonials",
  "faq",
  "pricing",
  "team",
] as const;

const sectionCss = readSectionCss();
const shell = () =>
  render(
    <EditorShell spec={fixtureSpec("valid-studio")} sectionCss={sectionCss} />,
  );
const sections = () => screen.getByRole("region", { name: /^Sections on/ });
const shown = () => {
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  return (
    new DOMParser().parseFromString(
      frame.getAttribute("srcdoc") ?? "",
      "text/html",
    ).body.textContent ?? ""
  );
};

describe.each(NEW_TYPES)("the %s section in the editor", (type) => {
  it("is in the library", () => {
    expect(isLibraryType(type)).toBe(true);
  });

  it("is added, selected, and its heading edited into the preview", async () => {
    const { container } = shell();
    fireEvent.click(
      within(sections()).getByRole("button", {
        name: UI.addName(SECTION_TYPE_LABEL[type]),
      }),
    );
    const heading = screen.getByRole("textbox", {
      // Testimonials' heading is optional, so no "(required)" there.
      name: /^Heading( \(required\))?$/,
    }) as HTMLInputElement;
    expect(heading.value).not.toBe("");
    fireEvent.change(heading, { target: { value: "A brand new heading" } });
    expect(shown()).toContain("A brand new heading");
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});

// A gallery is not in the library until P8.2 (a new one needs a gallery to
// point at); the gallery sections a site already has are editable.
describe("the gallery section in the editor", () => {
  it("is drawn, and its heading edited into the preview", async () => {
    const { container } = shell();
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Contact/ },
      ),
    );
    const rows = within(sections()).getAllByRole("listitem");
    const gallery = rows.find((row) => /Gallery/.test(row.textContent ?? ""))!;
    fireEvent.click(gallery.querySelector("button")!);
    expect(screen.queryByText(/no design yet/)).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Heading" }), {
      target: { value: "Our latest work" },
    });
    expect(shown()).toContain("Our latest work");
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});
