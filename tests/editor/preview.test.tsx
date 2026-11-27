import { describe, expect, it } from "vitest";
import { PREVIEW_BASE, renderPreviewDocument } from "@/editor/preview-document";
import {
  findSectionElement,
  pageSlugOfHref,
  showSelection,
} from "@/editor/preview-dom";
import { readSectionCss } from "@/renderer/section-css";
import { editedSpec, fixtureSpec, at } from "../renderer/helpers";

// P4.1: the preview is the real renderer's document, plus what the editor adds
// to it (page links as selections, the outlined section).

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");

/** The preview's HTML as a document the tests can query. */
function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("renderPreviewDocument", () => {
  const { html, plan } = renderPreviewDocument(studio, "", sectionCss);
  const doc = parse(html);

  it("is the renderer's own document: lang, title, one h1, landmarks, tokens", () => {
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(doc.documentElement.lang).toBe(studio.meta.language);
    expect(doc.title).toBe(plan.head.title);
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
    expect(doc.querySelector("main")).not.toBeNull();
    expect(doc.querySelector("footer")).not.toBeNull();
    expect(doc.querySelector("style")?.textContent).toContain(
      "--color-primary",
    );
  });

  it("writes links between pages under the preview base", () => {
    const hrefs = [...doc.querySelectorAll("header nav a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(href?.startsWith(PREVIEW_BASE)).toBe(true);
  });

  it("draws a hidden section, which the live site leaves out", () => {
    const hiddenFooter = studio.pages[2].sections.find(
      (section) => section.type === "footer",
    );
    expect(hiddenFooter?.visible).toBe(false);
    const preview = renderPreviewDocument(studio, "contact", sectionCss);
    expect(preview.plan.footers.map((s) => s.id)).toContain(hiddenFooter?.id);
    expect(parse(preview.html).querySelector("footer")).not.toBeNull();
  });

  it("leaves out a type that has no design yet", () => {
    const preview = renderPreviewDocument(studio, "contact", sectionCss);
    expect(preview.plan.skipped.map((s) => [s.type, s.reason])).toContainEqual([
      "gallery",
      "unimplemented",
    ]);
  });

  it("does not run anything: no script in the document", () => {
    expect(doc.querySelectorAll("script")).toHaveLength(0);
  });

  it("escapes the text of the spec (it is never markup)", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      const hero = at(raw, "pages", 0, "sections", 0);
      (hero.content as Record<string, unknown>).heading =
        '<img src=x onerror="alert(1)">';
    });
    const preview = renderPreviewDocument(spec, "", sectionCss);
    expect(parse(preview.html).querySelector("img[onerror]")).toBeNull();
    expect(parse(preview.html).querySelector("h1")?.textContent).toBe(
      '<img src=x onerror="alert(1)">',
    );
  });

  it("throws for a slug the spec has no page for", () => {
    expect(() => renderPreviewDocument(studio, "nope", sectionCss)).toThrow(
      RangeError,
    );
  });
});

describe("pageSlugOfHref", () => {
  it("reads the slug of a link to a page of the preview", () => {
    expect(pageSlugOfHref(PREVIEW_BASE)).toBe("");
    expect(pageSlugOfHref(`${PREVIEW_BASE}/`)).toBe("");
    expect(pageSlugOfHref(`${PREVIEW_BASE}/services`)).toBe("services");
    expect(pageSlugOfHref(`${PREVIEW_BASE}/visit/find-us/`)).toBe(
      "visit/find-us",
    );
    expect(pageSlugOfHref(`${PREVIEW_BASE}/services#team`)).toBe("services");
  });

  it("is null for every other link", () => {
    for (const href of [
      null,
      "",
      "/",
      "/about",
      "#main",
      "https://example.com",
      "mailto:a@b.co",
      "tel:+441234",
      `${PREVIEW_BASE}x`,
      `/other${PREVIEW_BASE}`,
    ]) {
      expect(pageSlugOfHref(href), String(href)).toBeNull();
    }
  });
});

describe("finding and outlining a section", () => {
  const { html, plan } = renderPreviewDocument(studio, "", sectionCss);

  it("finds each section's element, in the order the plan drew them", () => {
    const doc = parse(html);
    for (const section of plan.main) {
      const element = findSectionElement(doc, plan, section.id);
      expect(element?.closest("main"), section.id).not.toBeNull();
      // The section's own heading is inside the element found.
      expect(element?.querySelector("[id$='-heading']")?.id).toBe(
        `${section.id}-heading`,
      );
    }
    const footer = plan.footers[0];
    expect(findSectionElement(doc, plan, footer.id)?.tagName).toBe("FOOTER");
  });

  it("finds nothing for an unknown section, or when the page no longer matches the plan", () => {
    const doc = parse(html);
    expect(findSectionElement(doc, plan, "sec_nope")).toBeNull();
    doc.querySelector("main > *")?.remove();
    expect(findSectionElement(doc, plan, plan.main[1].id)).toBeNull();
  });

  it("outlines only the selected section, and moves the outline", () => {
    const doc = parse(html);
    const options = { color: "#1d4ed8", scroll: false };
    const [a, b] = plan.main;
    expect(showSelection(doc, plan, a.id, options)).toBe(true);
    expect(doc.querySelectorAll("[data-editor-selected]")).toHaveLength(1);
    expect(
      findSectionElement(doc, plan, a.id)?.hasAttribute("data-editor-selected"),
    ).toBe(true);
    expect(showSelection(doc, plan, b.id, options)).toBe(true);
    expect(doc.querySelectorAll("[data-editor-selected]")).toHaveLength(1);
    expect(
      findSectionElement(doc, plan, b.id)?.hasAttribute("data-editor-selected"),
    ).toBe(true);
    expect(doc.querySelectorAll("#editor-selection-style")).toHaveLength(1);
    expect(showSelection(doc, plan, null, options)).toBe(false);
    expect(doc.querySelectorAll("[data-editor-selected]")).toHaveLength(0);
  });

  it("scrolls the section into view only when asked", () => {
    const doc = parse(html);
    const calls: string[] = [];
    for (const element of doc.querySelectorAll("main > *")) {
      element.scrollIntoView = () => void calls.push("scroll");
    }
    showSelection(doc, plan, plan.main[0].id, { color: "#000", scroll: false });
    expect(calls).toEqual([]);
    showSelection(doc, plan, plan.main[0].id, { color: "#000", scroll: true });
    expect(calls).toEqual(["scroll"]);
  });

  it("writes only a hex colour into the stylesheet", () => {
    const doc = parse(html);
    showSelection(doc, plan, plan.main[0].id, {
      color: "red; } body { display: none",
      scroll: false,
    });
    const css = doc.getElementById("editor-selection-style")?.textContent ?? "";
    expect(css).toContain("outline: 4px solid currentColor");
    expect(css).not.toContain("display");
  });
});
