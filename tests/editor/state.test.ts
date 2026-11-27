import { describe, expect, it } from "vitest";
import {
  initialSelection,
  reconcile,
  selectPage,
  selectSection,
} from "@/editor/state";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.1: what the editor has selected, and how a stale selection is repaired.

const studio = fixtureSpec("valid-studio");
const HOME = "page_home";

describe("initialSelection", () => {
  it("is the home page (the empty slug) with no section", () => {
    expect(initialSelection(studio)).toEqual({ pageId: HOME, sectionId: null });
  });

  it("is the first page when no page has the empty slug", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      // Nothing links to the home page's slug, so changing it is valid.
      at(raw, "pages", 0).slug = "start";
    });
    expect(initialSelection(spec).pageId).toBe(spec.pages[0].id);
  });
});

describe("selectPage", () => {
  const start = initialSelection(studio);
  const services = studio.pages[1];

  it("selects the page and clears the section", () => {
    const withSection = {
      pageId: HOME,
      sectionId: studio.pages[0].sections[0].id,
    };
    expect(selectPage(studio, withSection, services.id)).toEqual({
      pageId: services.id,
      sectionId: null,
    });
  });

  it("keeps the section when the same page is selected again", () => {
    const withSection = {
      pageId: HOME,
      sectionId: studio.pages[0].sections[1].id,
    };
    expect(selectPage(studio, withSection, HOME)).toBe(withSection);
  });

  it("ignores a page that is not in the spec", () => {
    expect(selectPage(studio, start, "page_nope")).toBe(start);
  });
});

describe("selectSection", () => {
  it("selects a section of the selected page", () => {
    const id = studio.pages[0].sections[2].id;
    expect(selectSection(studio, initialSelection(studio), id)).toEqual({
      pageId: HOME,
      sectionId: id,
    });
  });

  it("ignores a section of another page, or one that does not exist", () => {
    const start = initialSelection(studio);
    const elsewhere = studio.pages[1].sections[0].id;
    expect(selectSection(studio, start, elsewhere)).toBe(start);
    expect(selectSection(studio, start, "sec_nope")).toBe(start);
  });
});

describe("reconcile", () => {
  it("returns the same object when the selection is valid", () => {
    const valid = { pageId: HOME, sectionId: studio.pages[0].sections[0].id };
    expect(reconcile(studio, valid)).toBe(valid);
  });

  it("falls back to the home page when the page is gone", () => {
    expect(reconcile(studio, { pageId: "page_gone", sectionId: null })).toEqual(
      { pageId: HOME, sectionId: null },
    );
  });

  it("clears a section that is gone, or that moved to another page", () => {
    expect(reconcile(studio, { pageId: HOME, sectionId: "sec_gone" })).toEqual({
      pageId: HOME,
      sectionId: null,
    });
    expect(
      reconcile(studio, {
        pageId: HOME,
        sectionId: studio.pages[1].sections[0].id,
      }),
    ).toEqual({ pageId: HOME, sectionId: null });
  });
});
