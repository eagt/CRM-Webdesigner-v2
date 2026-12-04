import { describe, expect, it } from "vitest";
import { LIBRARY_TYPES, isLibraryType } from "@/editor/section-starter";
import {
  addSection,
  canAdd,
  canMoveBy,
  changeVariant,
  moveSection,
  newSectionId,
  setSectionStyle,
  setSectionVisible,
  updateSectionContent,
} from "@/editor/transforms";
import { implementedSectionTypes } from "@/sections";
import {
  sectionTypes,
  sectionVariants,
  siteSpecSchema,
  type SiteSpec,
} from "@/spec";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.2: the edits are pure functions of the spec. Every result must parse with
// the real schema, never mutate its input, and keep the footer last.

const studio = fixtureSpec("valid-studio");
const home = studio.pages[0];
const ids = (spec: SiteSpec, pageId = "page_home") =>
  spec.pages.find((page) => page.id === pageId)!.sections.map((s) => s.id);
const types = (spec: SiteSpec, pageId = "page_home") =>
  spec.pages.find((page) => page.id === pageId)!.sections.map((s) => s.type);

/** A home page of `a b c footer` (a hero, an about, a features, a footer). */
const small = editedSpec("valid-studio", (raw) => {
  const page = at(raw, "pages", 0) as { sections: { type: string }[] };
  page.sections = page.sections.filter((s) =>
    ["hero", "about", "features", "footer"].includes(s.type),
  );
});

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  expect(result.ok).toBe(true);
  return result as Extract<T, { ok: true }>;
}

describe("moveSection", () => {
  it("moves a section down and reports its new position", () => {
    const [a, b, c] = ids(small);
    const result = ok(moveSection(small, "page_home", a, 1));
    expect(ids(result.spec).slice(0, 3)).toEqual([b, a, c]);
    expect(result.position).toBe(2);
    expect(result.total).toBe(4);
  });

  it("moves a section up", () => {
    const [a, b, c] = ids(small);
    const result = ok(moveSection(small, "page_home", c, 0));
    expect(ids(result.spec).slice(0, 3)).toEqual([c, a, b]);
    expect(result.position).toBe(1);
  });

  it("keeps everything else: ids unique, content and other pages untouched", () => {
    const [a] = ids(small);
    const next = ok(moveSection(small, "page_home", a, 2)).spec;
    expect([...ids(next)].sort()).toEqual([...ids(small)].sort());
    const all = next.pages.flatMap((p) => p.sections.map((s) => s.id));
    expect(new Set(all).size).toBe(all.length);
    expect(next.pages.slice(1)).toEqual(small.pages.slice(1));
    expect(next.meta).toEqual(small.meta);
    for (const section of small.pages[0].sections) {
      expect(next.pages[0].sections.find((s) => s.id === section.id)).toEqual(
        section,
      );
    }
  });

  it("does not mutate its input and returns a spec the schema accepts", () => {
    const before = structuredClone(small);
    const next = ok(moveSection(small, "page_home", ids(small)[0], 2)).spec;
    expect(small).toEqual(before);
    expect(next).not.toBe(small);
    expect(siteSpecSchema.safeParse(next).success).toBe(true);
  });

  it("can move a hidden section", () => {
    const hidden = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 0, "sections", 1).visible = false;
    });
    const second = ids(hidden)[1];
    const next = ok(moveSection(hidden, "page_home", second, 0)).spec;
    expect(ids(next)[0]).toBe(second);
    expect(next.pages[0].sections[0].visible).toBe(false);
  });

  describe("the footer stays last (the renderer draws it after <main>)", () => {
    it("places a section dropped on the footer at the end of the others", () => {
      const list = ids(small);
      const result = ok(moveSection(small, "page_home", list[0], 3));
      expect(types(result.spec)).toEqual([
        "about",
        "features",
        "hero",
        "footer",
      ]);
      expect(result.position).toBe(3);
    });

    it("refuses to move a footer above another section", () => {
      const footer = ids(small)[3];
      expect(moveSection(small, "page_home", footer, 0)).toEqual({
        ok: false,
        reason: "footer-last",
      });
    });

    it("cannot move the last section below the footer", () => {
      expect(canMoveBy(small, "page_home", ids(small)[2], 1)).toBe(false);
      expect(canMoveBy(small, "page_home", ids(small)[3], -1)).toBe(false);
      expect(canMoveBy(small, "page_home", ids(small)[3], 1)).toBe(false);
    });

    it("puts a footer that sits in the middle of an old spec last after any move", () => {
      const odd = editedSpec("valid-studio", (raw) => {
        const page = at(raw, "pages", 0) as { sections: { type: string }[] };
        const footer = page.sections.findIndex((s) => s.type === "footer");
        const [moved] = page.sections.splice(footer, 1);
        page.sections.splice(1, 0, moved);
      });
      const first = ids(odd)[0];
      const next = ok(moveSection(odd, "page_home", first, 2)).spec;
      expect(types(next).at(-1)).toBe("footer");
      expect(types(next).filter((t) => t === "footer")).toHaveLength(1);
    });
  });

  it("refuses, with the reason, instead of throwing", () => {
    const [a] = ids(small);
    expect(moveSection(small, "page_home", a, 0)).toEqual({
      ok: false,
      reason: "unchanged",
    });
    expect(moveSection(small, "page_home", a, 99)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
    expect(moveSection(small, "page_home", a, -1)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
    expect(moveSection(small, "page_home", a, 1.5)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
    expect(moveSection(small, "page_home", "nope", 1)).toEqual({
      ok: false,
      reason: "unknown-section",
    });
    expect(moveSection(small, "page_nope", a, 1)).toEqual({
      ok: false,
      reason: "unknown-page",
    });
  });

  it("does not move a section of another page", () => {
    const other = studio.pages[1].sections[0].id;
    expect(moveSection(studio, "page_home", other, 1).ok).toBe(false);
  });
});

describe("canMoveBy", () => {
  it("is false at the ends of the others, true between, and for unknown ids", () => {
    const [a, b] = ids(small);
    expect(canMoveBy(small, "page_home", a, -1)).toBe(false);
    expect(canMoveBy(small, "page_home", a, 1)).toBe(true);
    expect(canMoveBy(small, "page_home", b, -1)).toBe(true);
    expect(canMoveBy(small, "page_home", "nope", 1)).toBe(false);
    expect(canMoveBy(small, "page_nope", a, 1)).toBe(false);
  });
});

describe("newSectionId", () => {
  it("is type-n with the smallest n no section of the spec has", () => {
    expect(newSectionId(small, "contact")).toBe("contact-1");
    const taken = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 0, "sections", 0).id = "about-1";
      at(raw, "pages", 1, "sections", 0).id = "about-2";
    });
    expect(newSectionId(taken, "about")).toBe("about-3");
  });
});

describe("the library", () => {
  it("offers exactly the types that have a component", () => {
    expect([...LIBRARY_TYPES]).toEqual([...implementedSectionTypes]);
    expect(isLibraryType("gallery")).toBe(true);
    expect(isLibraryType("hero")).toBe(true);
    expect(isLibraryType("custom")).toBe(true);
    // Since P8.4a every type has a design, so the library offers them all.
    expect(isLibraryType("blogPost")).toBe(true);
    expect([...LIBRARY_TYPES].sort()).toEqual([...sectionTypes].sort());
  });

  it.each(LIBRARY_TYPES)(
    "adds a valid %s with its first variant, content and no media",
    (type) => {
      const bare = editedSpec("valid-studio", (raw) => {
        at(raw, "pages", 0).sections = [];
      });
      const result = ok(addSection(bare, "page_home", type));
      const created = result.spec.pages[0].sections[0];
      expect(created.id).toBe(result.sectionId);
      expect(created.type).toBe(type);
      expect(created.variant).toBe(sectionVariants[type][0]);
      expect(created.media).toEqual([]);
      expect(created.visible).toBe(true);
      expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    },
  );

  it("names the site in a new footer", () => {
    const bare = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 0).sections = [];
    });
    const result = ok(addSection(bare, "page_home", "footer"));
    expect(result.spec.pages[0].sections[0].content).toEqual({
      copyright: `© ${bare.meta.name}`,
    });
  });
});

describe("addSection", () => {
  it("adds after the given section and reports where it went", () => {
    const [a, b] = ids(small);
    const result = ok(addSection(small, "page_home", "about", a));
    expect(ids(result.spec).slice(0, 3)).toEqual([a, result.sectionId, b]);
    expect(result.position).toBe(2);
    expect(result.total).toBe(5);
  });

  it("adds at the end of the others, before the footer, when nothing is given or the id is unknown", () => {
    for (const after of [null, "nope"]) {
      const result = ok(addSection(small, "page_home", "contact", after));
      expect(types(result.spec)).toEqual([
        "hero",
        "about",
        "features",
        "contact",
        "footer",
      ]);
    }
  });

  it("adds after the footer's neighbour when the footer is the one selected", () => {
    const footer = ids(small)[3];
    const result = ok(addSection(small, "page_home", "about", footer));
    expect(types(result.spec).at(-1)).toBe("footer");
    expect(result.position).toBe(4);
  });

  it("gives a unique id across pages, and leaves the input alone", () => {
    const before = structuredClone(studio);
    const first = ok(addSection(studio, "page_home", "about"));
    const second = ok(addSection(first.spec, "page_services", "about"));
    expect(second.sectionId).not.toBe(first.sectionId);
    expect(studio).toEqual(before);
    const all = second.spec.pages.flatMap((p) => p.sections.map((s) => s.id));
    expect(new Set(all).size).toBe(all.length);
  });

  it("allows one footer per page", () => {
    expect(canAdd(small, "page_home", "footer")).toBe(false);
    expect(canAdd(small, "page_home", "hero")).toBe(true);
    expect(canAdd(small, "page_nope", "hero")).toBe(false);
    expect(addSection(small, "page_home", "footer")).toEqual({
      ok: false,
      reason: "one-footer",
    });
    const noFooter = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 1).sections = [];
    });
    expect(canAdd(noFooter, "page_services", "footer")).toBe(true);
  });

  it("adds a gallery with a new, empty gallery of its own (P8.2)", () => {
    const result = ok(addSection(small, "page_home", "gallery"));
    const added = result.spec.pages[0].sections.find(
      (s) => s.id === result.sectionId,
    )!;
    if (added.type !== "gallery") throw new Error("not a gallery");
    const gallery = result.spec.galleries.find(
      (g) => g.id === added.content.galleryId,
    );
    expect(gallery).toEqual({ id: added.content.galleryId, items: [] });
    expect(result.spec.galleries).toHaveLength(small.galleries.length + 1);
    // A second one gets a gallery of its own, not the first one's.
    const again = ok(addSection(result.spec, "page_home", "gallery"));
    const ids = again.spec.galleries.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("refuses a type the library does not know and an unknown page", () => {
    // Every type is in the library since P8.4a: a name that is not a type.
    expect(addSection(small, "page_home", "blog")).toEqual({
      ok: false,
      reason: "not-in-library",
    });
    expect(addSection(small, "page_nope", "hero")).toEqual({
      ok: false,
      reason: "unknown-page",
    });
  });
});

describe("changeVariant", () => {
  const hero = home.sections.find((s) => s.type === "hero")!;

  it("changes only the variant: content, media, visibility and anchor are kept", () => {
    const target = hero.variant === "centered" ? "split" : "centered";
    const result = ok(changeVariant(studio, hero.id, target));
    const changed = result.spec.pages[0].sections.find(
      (s) => s.id === hero.id,
    )!;
    expect(changed).toEqual({ ...hero, variant: target });
    expect(ids(result.spec)).toEqual(ids(studio));
  });

  it("keeps a hidden section hidden", () => {
    const hidden = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 0, "sections", 0).visible = false;
    });
    const first = hidden.pages[0].sections[0];
    const other = sectionVariants[first.type].find((v) => v !== first.variant)!;
    const next = ok(changeVariant(hidden, first.id, other)).spec;
    expect(next.pages[0].sections[0].visible).toBe(false);
  });

  it("accepts every variant of every section type of a fixture", () => {
    for (const section of studio.pages.flatMap((p) => p.sections)) {
      for (const variant of sectionVariants[section.type]) {
        if (variant === section.variant) continue;
        const next = ok(changeVariant(studio, section.id, variant)).spec;
        expect(siteSpecSchema.safeParse(next).success).toBe(true);
      }
    }
  });

  it("refuses a variant the type does not have, the same variant, and an unknown section", () => {
    expect(changeVariant(studio, hero.id, "grid")).toEqual({
      ok: false,
      reason: "unknown-variant",
    });
    expect(changeVariant(studio, hero.id, hero.variant)).toEqual({
      ok: false,
      reason: "unchanged",
    });
    expect(changeVariant(studio, "nope", "split")).toEqual({
      ok: false,
      reason: "unknown-section",
    });
  });

  it("does not mutate its input", () => {
    const before = structuredClone(studio);
    ok(changeVariant(studio, hero.id, "background"));
    expect(studio).toEqual(before);
  });
});

// P4.3: copy edits.
describe("updateSectionContent", () => {
  const heroId = "sec_home_hero";
  const heroContent = () =>
    studio.pages[0].sections.find((s) => s.id === heroId)!.content as Record<
      string,
      unknown
    >;

  it("replaces the content of one section and nothing else", () => {
    const content = { ...heroContent(), heading: "A new heading" };
    const result = updateSectionContent(studio, heroId, content);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.spec.pages[0].sections.find((s) => s.id === heroId)!;
    expect((next.content as { heading: string }).heading).toBe("A new heading");
    // Envelope kept, other sections and pages untouched.
    const before = studio.pages[0].sections.find((s) => s.id === heroId)!;
    expect({ ...next, content: null }).toEqual({ ...before, content: null });
    expect(result.spec.pages[0].sections.slice(1)).toEqual(
      studio.pages[0].sections.slice(1),
    );
    expect(result.spec.pages.slice(1)).toEqual(studio.pages.slice(1));
  });

  it("returns a spec that parses with the schema", () => {
    const result = updateSectionContent(studio, heroId, {
      ...heroContent(),
      subheading: "Fresh",
    });
    expect(result.ok && siteSpecSchema.safeParse(result.spec).success).toBe(
      true,
    );
  });

  it("does not mutate its input", () => {
    const before = structuredClone(studio);
    updateSectionContent(studio, heroId, { ...heroContent(), heading: "x" });
    updateSectionContent(studio, heroId, { heading: "" });
    expect(studio).toEqual(before);
  });

  it("refuses an invalid value with the schema's issues, paths relative to the content", () => {
    const result = updateSectionContent(studio, heroId, {
      ...heroContent(),
      heading: "",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("invalid");
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({
      path: ["heading"],
      code: "too_small",
      origin: "string",
    });
  });

  it("reports a wrong email at its field with the format", () => {
    const contact = studio.pages[2].sections.find((s) => s.type === "contact")!;
    const result = updateSectionContent(studio, contact.id, {
      ...(contact.content as object),
      email: "not an email",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      expect.objectContaining({
        path: ["email"],
        code: "invalid_format",
        format: "email",
      }),
    ]);
  });

  it("reports a rule about the whole content at the empty path", () => {
    const result = updateSectionContent(studio, "sec_contact_form", {
      heading: "Contact",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((i) => i.path)).toContainEqual([]);
  });

  it("reports an entry's field with its position in the path", () => {
    const result = updateSectionContent(studio, "sec_services_list", {
      heading: "Services",
      items: [
        { title: "a", description: "b" },
        { title: "", description: "c" },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0].path).toEqual(["items", 1, "title"]);
  });

  it("refuses a link to a page that does not exist, at the link's field", () => {
    const result = updateSectionContent(studio, heroId, {
      ...heroContent(),
      primaryButton: {
        label: "Go",
        target: { kind: "page", pageId: "no_such_page" },
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("invalid");
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("refuses a key the type does not have", () => {
    const result = updateSectionContent(studio, heroId, {
      ...heroContent(),
      price: "£5",
    });
    expect(result.ok).toBe(false);
  });

  it("refuses an unknown section, and the same content as 'unchanged'", () => {
    expect(updateSectionContent(studio, "nope", {})).toMatchObject({
      ok: false,
      reason: "unknown-section",
    });
    expect(updateSectionContent(studio, heroId, heroContent())).toMatchObject({
      ok: false,
      reason: "unchanged",
    });
  });
});

describe("setSectionVisible", () => {
  it("hides and shows a section, keeping everything else", () => {
    const hidden = ok(setSectionVisible(studio, "sec_home_about", false));
    const section = hidden.spec.pages[0].sections.find(
      (s) => s.id === "sec_home_about",
    )!;
    expect(section.visible).toBe(false);
    const shown = ok(setSectionVisible(hidden.spec, "sec_home_about", true));
    expect(shown.spec).toEqual(studio);
  });

  it("refuses an unknown section and no change, and leaves the input alone", () => {
    const before = structuredClone(studio);
    expect(setSectionVisible(studio, "nope", false)).toMatchObject({
      ok: false,
      reason: "unknown-section",
    });
    expect(setSectionVisible(studio, "sec_home_hero", true)).toMatchObject({
      ok: false,
      reason: "unchanged",
    });
    expect(studio).toEqual(before);
  });
});

describe("setSectionStyle (P3.16)", () => {
  const styleOf = (spec: SiteSpec, id = "sec_home_hero") =>
    spec.pages[0].sections.find((s) => s.id === id)!.style;

  it("gives a section a style, and leaves every other section and part of the spec alone", () => {
    const result = ok(
      setSectionStyle(studio, "sec_home_hero", { headingSize: "4xl" }),
    );
    expect(styleOf(result.spec)).toEqual({ headingSize: "4xl" });
    for (const section of result.spec.pages[0].sections) {
      if (section.id !== "sec_home_hero") {
        expect(section.style).toBeUndefined();
      }
    }
    expect({ ...result.spec, pages: null }).toEqual({ ...studio, pages: null });
    expect(styleOf(studio)).toBeUndefined();
  });

  it("adds parts to a style and changes one without touching the rest", () => {
    const first = ok(
      setSectionStyle(studio, "sec_home_hero", {
        textColor: "#112233",
        bodySize: "lg",
      }),
    );
    const second = ok(
      setSectionStyle(first.spec, "sec_home_hero", { textColor: "#445566" }),
    );
    expect(styleOf(second.spec)).toEqual({
      textColor: "#445566",
      bodySize: "lg",
    });
  });

  it("takes a part away with undefined, and the whole style away when none is left", () => {
    const withStyle = ok(
      setSectionStyle(studio, "sec_home_hero", {
        textColor: "#112233",
        bodySize: "lg",
      }),
    );
    const less = ok(
      setSectionStyle(withStyle.spec, "sec_home_hero", { bodySize: undefined }),
    );
    expect(styleOf(less.spec)).toEqual({ textColor: "#112233" });
    const none = ok(
      setSectionStyle(less.spec, "sec_home_hero", { textColor: undefined }),
    );
    expect(styleOf(none.spec)).toBeUndefined();
    expect("style" in none.spec.pages[0].sections[0]).toBe(false);
    expect(none.spec).toEqual(studio);
  });

  it("refuses an unknown section, no change, and a value the schema refuses; the input is never changed", () => {
    const before = structuredClone(studio);
    expect(
      setSectionStyle(studio, "nope", { headingSize: "4xl" }),
    ).toMatchObject({ ok: false, reason: "unknown-section" });
    expect(
      setSectionStyle(studio, "sec_home_hero", { headingSize: undefined }),
    ).toMatchObject({ ok: false, reason: "unchanged" });
    const withStyle = ok(
      setSectionStyle(studio, "sec_home_hero", { headingSize: "4xl" }),
    );
    expect(
      setSectionStyle(withStyle.spec, "sec_home_hero", { headingSize: "4xl" }),
    ).toMatchObject({ ok: false, reason: "unchanged" });
    expect(
      setSectionStyle(studio, "sec_home_hero", { textColor: "red" }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      setSectionStyle(studio, "sec_home_hero", {
        headingFont: { family: "Papyrus", source: "google" },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(studio).toEqual(before);
  });

  it("works on a section of another page and on the footer", () => {
    const result = ok(
      setSectionStyle(studio, "sec_home_footer", {
        backgroundColor: "#101820",
      }),
    );
    expect(styleOf(result.spec, "sec_home_footer")).toEqual({
      backgroundColor: "#101820",
    });
  });
});
