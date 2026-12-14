import { describe, expect, it } from "vitest";
import { carryOverTeamWork } from "@/ai/carry-over";
import { exportFontFamilies } from "@/export/fonts";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { diffSpecs, siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// X.14: the header's own look, `design.navbar`. Optional: a site without it is
// drawn as before.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();
const page = (spec: SiteSpec) => renderPageHtml(spec, "", { sectionCss });
const headerTag = (spec: SiteSpec) => /<header[^>]*>/.exec(page(spec))![0];

const withHeader = (header: unknown, spec: SiteSpec = studio) =>
  siteSpecSchema.parse({ ...spec, design: { ...spec.design, navbar: header } });

const all = {
  backgroundColor: "#102030",
  textColor: "#ffffff",
  font: { family: "Lora", source: "google" },
  textSize: "lg",
  height: "tall",
  width: "content",
};

describe("design.navbar in the spec", () => {
  it("takes every part, and a spec without it is still valid", () => {
    expect(withHeader(all).design.navbar).toEqual(all);
    expect(studio.design.navbar).toBeUndefined();
  });

  it.each([
    ["an empty style", {}],
    ["a colour that is not hex", { backgroundColor: "red" }],
    ["a font not on the list", { font: { family: "X", source: "google" } }],
    ["a size that is not a step", { textSize: "40px" }],
    ["a free height", { height: "90px" }],
    ["an unknown part", { padding: 4 }],
  ])("refuses %s", (_name, header) => {
    expect(() => withHeader(header)).toThrow();
  });

  it("is reported as a design change in the history", () => {
    const diff = diffSpecs(studio, withHeader(all));
    expect(diff.design.map((change) => change.path[0])).toContain("navbar");
  });

  it("is kept when the site is written again", () => {
    const stored = withHeader(all);
    expect(carryOverTeamWork(stored, studio).spec.design.navbar).toEqual(all);
  });
});

describe("the header drawn", () => {
  it("is as before without a header style", () => {
    expect(headerTag(studio)).toBe('<header class="site-header">');
  });

  it("carries its colours, font and steps", () => {
    const tag = headerTag(withHeader(all));
    expect(tag).toContain("section-style");
    expect(tag).toContain("site-header--text-lg");
    expect(tag).toContain("site-header--tall");
    expect(tag).toContain("site-header--contained");
    // Lined up with the sections by using their own container.
    expect(page(withHeader(all))).toContain(
      'class="site-header__inner section-container"',
    );
    expect(page(studio)).not.toContain('class="site-header__inner');
    expect(tag).toContain("--color-background:#102030");
    expect(tag).toContain("--color-text:#ffffff");
    expect(tag).toContain("--font-heading:");
    expect(tag).toContain("Lora");
    expect(page(withHeader(all))).toContain(".site-header--tall {");
  });

  it("keeps the sticky header's class", () => {
    const sticky = siteSpecSchema.parse({
      ...studio,
      meta: { ...studio.meta, stickyHeader: true },
    });
    const tag = headerTag(withHeader({ height: "short" }, sticky));
    expect(tag).toContain("site-header--sticky");
    expect(tag).toContain("site-header--short");
  });

  it("loads its font, on the page and in the export", () => {
    const spec = withHeader({ font: { family: "Lora", source: "google" } });
    expect(page(spec)).toMatch(/fonts\.googleapis\.com[^"]*family=Lora/);
    expect(exportFontFamilies(spec)).toContain("Lora");
  });
});
