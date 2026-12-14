import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { PreviewPane } from "@/editor/PreviewPane";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// X.14: the header's own panel in the editor.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();

const srcdoc = () =>
  screen.getByTitle(/^Preview of the/).getAttribute("srcdoc") ?? "";
const panel = () => screen.getByRole("region", { name: "Navbar style" });
const shell = () =>
  render(<EditorShell spec={studio} sectionCss={sectionCss} />);

describe("the header style panel", () => {
  it("changes the header's background, and Reset takes it back", () => {
    shell();
    fireEvent.change(
      within(panel()).getByRole("textbox", {
        name: "Navbar background colour",
      }),
      { target: { value: "#102030" } },
    );
    expect(srcdoc()).toContain("--color-background:#102030");
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Reset to Site Style" }),
    );
    expect(srcdoc()).not.toContain("--color-background:#102030");
  });

  it("sets the font, text size, height and width", () => {
    shell();
    const choose = (name: string, value: string) =>
      fireEvent.change(within(panel()).getByRole("combobox", { name }), {
        target: { value },
      });
    choose("Navbar font", "Lora");
    choose("Navbar text size", "xl");
    choose("Navbar height", "tall");
    choose("Navbar width", "content");
    expect(srcdoc()).toContain("site-header--text-xl");
    expect(srcdoc()).toContain("site-header--tall");
    expect(srcdoc()).toContain("site-header--contained");
    expect(srcdoc()).toContain("family=Lora");
  });

  it("names text that is hard to read, and fixes it", () => {
    shell();
    fireEvent.change(
      within(panel()).getByRole("textbox", { name: "Navbar text colour" }),
      { target: { value: "#eeeeee" } },
    );
    expect(within(panel()).getByText(/hard to read/)).toBeTruthy();
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Fix Colours" }),
    );
    expect(within(panel()).queryByText(/hard to read/)).toBeNull();
  });

  it("has no accessibility violations", async () => {
    shell();
    await expectNoA11yViolations(panel());
  });
});

describe("the header in the preview", () => {
  it("is selected by a click, and outlined", () => {
    const onSelectHeader = vi.fn();
    const props = {
      spec: studio,
      slug: "",
      pageTitle: studio.pages[0]!.title,
      sectionCss,
      onOpenPage: vi.fn(),
      onSelectSection: vi.fn(),
      onSelectHeader,
    };
    const view = render(<PreviewPane {...props} selectedSectionId={null} />);
    const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
    const doc = frame.contentDocument as Document;
    doc.open();
    doc.write(frame.getAttribute("srcdoc") ?? "");
    doc.close();
    (
      frame.contentWindow as Window & typeof globalThis
    ).Element.prototype.scrollIntoView = vi.fn();
    fireEvent.load(frame);
    fireEvent.click(doc.querySelector("header")!);
    expect(onSelectHeader).toHaveBeenCalled();
    view.rerender(<PreviewPane {...props} selectedSectionId="header:site" />);
    expect(
      doc.querySelector("header")!.hasAttribute("data-editor-selected"),
    ).toBe(true);
  });
});
