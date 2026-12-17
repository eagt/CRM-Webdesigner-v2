import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { renderPreviewDocument } from "@/editor/preview-document";
import { findSectionElement, sectionIdOf } from "@/editor/preview-dom";
import { setLayout } from "@/editor/seo-transforms";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// A one-page site in the editor: the preview shows every page stacked in the
// middle (the frame has no scripts, so the menu does not hide anything), and a
// click on any section selects it, whichever page it belongs to.

const sectionCss = readSectionCss();
const base = fixtureSpec("valid-studio");
const single = (() => {
  const r = setLayout(base, "single");
  if (!r.ok) throw new Error("setLayout");
  return r.spec;
})();
const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");

describe("the preview document of a one-page site", () => {
  it("draws the sections of every page, and the footer once", () => {
    const { html, plan } = renderPreviewDocument(single, "", sectionCss);
    const doc = parse(html);
    expect(doc.querySelectorAll("main [data-page-group]").length).toBe(
      single.pages.length,
    );
    expect(doc.querySelectorAll("body > footer").length).toBe(
      plan.footers.length,
    );
    expect(doc.querySelectorAll("main [data-page-group] > *").length).toBe(
      plan.main.length,
    );
  });

  it("finds a section of a later page, and the section under a click", () => {
    const { html, plan } = renderPreviewDocument(single, "", sectionCss);
    const doc = parse(html);
    const last = plan.main[plan.main.length - 1]!;
    const element = findSectionElement(doc, plan, last.id);
    expect(element).not.toBeNull();
    expect(sectionIdOf(doc, plan, element!)).toBe(last.id);
  });

  it("is page by page for a site without the layout", () => {
    const { html } = renderPreviewDocument(base, "", sectionCss);
    expect(parse(html).querySelector("[data-page-group]")).toBeNull();
  });
});

describe("the editor of a one-page site", () => {
  it("shows every page in the preview, and selecting a section of another page opens that page", () => {
    render(<EditorShell spec={single} sectionCss={sectionCss} />);
    const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
    const html = frame.getAttribute("srcdoc") ?? "";
    expect(parse(html).querySelectorAll("[data-page-group]").length).toBe(
      single.pages.length,
    );
    // The list still shows the sections of the one chosen page.
    const region = screen.getByRole("region", { name: /^Sections on/ });
    expect(within(region).getAllByRole("listitem").length).toBeGreaterThan(0);
    // Choosing another page in the list shows its sections, the preview stays whole.
    const pages = screen.getByRole("navigation", { name: /pages/i });
    fireEvent.click(within(pages).getAllByRole("button")[1]!);
    expect(
      (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
        "srcdoc",
      ),
    ).toBe(html);
  });
});

describe("where the one-page box is", () => {
  // Owner, 2026-12-17 (X.13): moved out of the page list, to the top of the column.
  it("sits above the page list, not inside it", () => {
    render(<EditorShell spec={base} sectionCss={sectionCss} />);
    const box = screen.getByRole("checkbox", { name: /One-page site/ });
    const pages = screen.getByRole("navigation", { name: /pages/i });
    expect(pages.contains(box)).toBe(false);
    expect(
      box.compareDocumentPosition(pages) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
