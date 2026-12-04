import { describe, expect, it } from "vitest";
import { pageEntries, sectionEntries } from "@/editor/outline";
import { SECTION_TYPE_LABEL } from "@/editor/strings";
import { sectionTypes } from "@/spec";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.1: the lists the editor shows are made from the spec alone.

const studio = fixtureSpec("valid-studio");

/** Studio with the blog's post list (drawn since P8.4a) first on Contact. */
const withPost = editedSpec("valid-studio", (raw) => {
  (at(raw, "pages", 2).sections as unknown[]).unshift({
    id: "sec_post",
    type: "blogPost",
    variant: "default",
    content: {},
    media: [],
    visible: true,
  });
});

describe("pageEntries", () => {
  it("lists every page in spec order with its address and section count", () => {
    expect(pageEntries(studio)).toEqual([
      {
        id: "page_home",
        title: expect.any(String),
        slug: "",
        path: "/",
        sectionCount: 6,
      },
      expect.objectContaining({ slug: "services", path: "/services" }),
      expect.objectContaining({ slug: "contact", path: "/contact" }),
    ]);
    expect(pageEntries(studio).map((page) => page.sectionCount)).toEqual(
      studio.pages.map((page) => page.sections.length),
    );
  });
});

describe("sectionEntries", () => {
  it("lists the sections of a page in order, named by type", () => {
    const entries = sectionEntries(studio, "page_home");
    expect(entries.map((entry) => entry.id)).toEqual(
      studio.pages[0].sections.map((section) => section.id),
    );
    expect(entries[0]).toMatchObject({ type: "hero", label: "Top banner" });
    expect(entries[0].hint).toBe(
      (studio.pages[0].sections[0].content as { heading: string }).heading,
    );
  });

  it("is empty for a page that is not in the spec", () => {
    expect(sectionEntries(studio, "page_nope")).toEqual([]);
  });

  it("marks a hidden section, and every type as drawn", () => {
    // Since P8.4a every type has a design (the blog's post list was the last),
    // so no entry is undrawn; before, gallery, custom and then the blog post
    // were the example of one.
    const contact = withPost.pages[2];
    const entries = sectionEntries(withPost, contact.id);
    const hiddenFooter = entries.find((entry) => entry.type === "footer");
    expect(hiddenFooter).toMatchObject({ visible: false, drawn: true });
    expect(entries.every((entry) => entry.drawn)).toBe(true);
    expect(entries.find((entry) => entry.type === "blogPost")).toMatchObject({
      visible: true,
      drawn: true,
    });
    expect(entries.find((entry) => entry.type === "contact")).toMatchObject({
      visible: true,
      drawn: true,
    });
  });

  it("shortens a long heading and has no hint for a section without one", () => {
    const long = "A very long heading ".repeat(10).trim();
    const spec = editedSpec("valid-studio", (raw) => {
      const hero = at(raw, "pages", 0, "sections", 0);
      (hero.content as Record<string, unknown>).heading = long;
    });
    const [hero] = sectionEntries(spec, "page_home");
    expect(hero.hint).toHaveLength(60);
    expect(hero.hint?.endsWith("…")).toBe(true);
    // A footer has no heading of its own in the fixture.
    const footer = sectionEntries(studio, "page_home").find(
      (entry) => entry.type === "footer",
    );
    expect(footer?.hint).toBeNull();
  });
});

describe("section type labels", () => {
  it("names every section type of the spec, with no two the same", () => {
    expect(Object.keys(SECTION_TYPE_LABEL).sort()).toEqual(
      [...sectionTypes].sort(),
    );
    const labels = Object.values(SECTION_TYPE_LABEL);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
