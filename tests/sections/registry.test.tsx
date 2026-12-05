import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  publishedPosts,
  sectionTypes,
  sectionVariants,
  siteSpecSchema,
} from "@/spec";
import {
  aboutVariants,
  blogVariants,
  contactVariants,
  ctaVariants,
  customVariants,
  faqVariants,
  featuresVariants,
  galleryVariants,
  pricingVariants,
  teamVariants,
  testimonialsVariants,
  footerVariants,
  heroVariants,
  implementedSectionTypes,
  indexMedia,
  isImplemented,
  SectionView,
  sectionStylesheets,
  servicesVariants,
} from "@/sections";
import { TOKEN_NAMES } from "../../tools/design-lint/design-values.mjs";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, hrefOf, implementedVariants, renderSection } from "./helpers";

// Vitest runs from the repository root (jsdom has no file URL for import.meta).
const SECTIONS_DIR = path.join(process.cwd(), "src/sections");

/** Every class name that some stylesheet of the sections defines. */
function definedClasses(): Set<string> {
  const classes = new Set<string>();
  for (const file of sectionStylesheets) {
    const css = readFileSync(path.join(SECTIONS_DIR, file), "utf8");
    for (const match of css.matchAll(/\.([A-Za-z_][\w-]*)/g))
      classes.add(match[1]);
  }
  return classes;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(path.join(dir, entry.name))
      : [path.join(dir, entry.name)],
  );
}

describe("section registry", () => {
  it("has a component for every variant of every implemented type, and no other", () => {
    const maps = {
      hero: heroVariants,
      about: aboutVariants,
      services: servicesVariants,
      features: featuresVariants,
      testimonials: testimonialsVariants,
      faq: faqVariants,
      pricing: pricingVariants,
      team: teamVariants,
      gallery: galleryVariants,
      cta: ctaVariants,
      custom: customVariants,
      blogPost: blogVariants,
      contact: contactVariants,
      footer: footerVariants,
    };
    expect([...implementedSectionTypes].sort()).toEqual(
      Object.keys(maps).sort(),
    );
    for (const type of implementedSectionTypes) {
      expect(Object.keys(maps[type]).sort()).toEqual(
        [...sectionVariants[type]].sort(),
      );
    }
  });

  it("renders every implemented variant from the example content", () => {
    for (const [type, variant] of implementedVariants) {
      const { container, unmount } = renderSection(build(type, variant));
      expect(container.firstElementChild, `${type}/${variant}`).not.toBeNull();
      unmount();
    }
  });

  it("draws every section type of the spec", () => {
    // Since P8.4a (the blog's post list) no type is without a design, so the
    // old test of a type that renders nothing has nothing left to test.
    expect([...implementedSectionTypes].sort()).toEqual(
      [...sectionTypes].sort(),
    );
    expect(sectionTypes.every(isImplemented)).toBe(true);
  });

  it("lists every stylesheet in src/sections, and each exists", () => {
    const onDisk = walk(SECTIONS_DIR)
      .filter((file) => file.endsWith(".css"))
      .map((file) =>
        path.relative(SECTIONS_DIR, file).split(path.sep).join("/"),
      )
      .sort();
    expect([...sectionStylesheets].sort()).toEqual(onDisk);
    expect(sectionStylesheets[0]).toBe("shared/shared.css");
  });
});

describe("markup follows the styling contract", () => {
  const classes = definedClasses();

  it.each(implementedVariants)(
    "%s/%s: only styled class names, no style attribute or element, tokens only",
    (type, variant) => {
      const { container } = renderSection(build(type, variant));
      const used = new Set<string>();
      for (const el of container.querySelectorAll("*")) {
        el.classList.forEach((name) => used.add(name));
        // Inline style is for the rare dynamic case; none is needed today. If one
        // is added it may only name contract custom properties.
        const style = el.getAttribute("style") ?? "";
        for (const match of style.matchAll(/var\((--[\w-]+)/g)) {
          expect(TOKEN_NAMES).toContain(match[1]);
        }
        expect(el.tagName).not.toBe("STYLE");
      }
      // A section's own block class (`hero`, `about`...) is a hook with no rules
      // of its own; every other class must be styled somewhere.
      // The post list's block is `blog` (P8.4a), not its type's name.
      const hooks = new Set([
        ...(implementedSectionTypes as readonly string[]),
        "blog",
      ]);
      expect(
        [...used].filter((name) => !classes.has(name) && !hooks.has(name)),
      ).toEqual([]);
    },
  );

  it("every stylesheet class belongs to a section block (no generic names)", () => {
    const blocks =
      /^(section(-[a-z]+)?|hero|about|services|features|testimonials|faq|pricing|team|gallery|contact|cta|custom|blog|blog-post|footer)(__|--|$)/;
    expect([...classes].filter((name) => !blocks.test(name))).toEqual([]);
  });
});

describe("heading levels across all variants", () => {
  it.each(implementedVariants)(
    "%s/%s: h1 only in the hero, the rest h2 then h3",
    (type, variant) => {
      const { container } = renderSection(build(type, variant));
      const levels = [...container.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(
        (h) => Number(h.tagName[1]),
      );
      expect(levels.filter((l) => l === 1)).toHaveLength(
        type === "hero" ? 1 : 0,
      );
      expect(levels.filter((l) => l > 3)).toEqual([]);
      // Never skip a level: the first is h1 (hero) or h2, and a step down is one at a time.
      levels.forEach((level, i) => {
        if (i > 0) expect(level - levels[i - 1]).toBeLessThanOrEqual(1);
      });
    },
  );
});

// `import.meta.glob` (Vite) rather than tests/spec/fixtures.ts, which reads the
// folder with a file URL that jsdom does not provide.
const fixtures = import.meta.glob<unknown>("../fixtures/spec/valid-*.json", {
  eager: true,
  import: "default",
});

describe("the fixture specs", () => {
  expect(Object.keys(fixtures).length).toBeGreaterThanOrEqual(3);
  it.each(Object.entries(fixtures))(
    "%s: every implemented section renders, with no axe violations",
    async (_name, json) => {
      const spec = siteSpecSchema.parse(structuredClone(json));
      const context = {
        media: indexMedia(spec.mediaLibrary),
        forms: spec.forms,
        footerLinks: spec.navigation.footer,
        galleries: spec.galleries,
        hrefOf,
        blog: {
          posts: publishedPosts(spec.blog).map((post) => ({
            post,
            href: `/blog/${post.slug}`,
          })),
          href: "/blog",
          language: spec.meta.language,
          pagination: null,
          category: null,
          categories: [],
        },
      };
      const sections = spec.pages
        .flatMap((page) => page.sections)
        .filter((section) => isImplemented(section.type));
      expect(sections.length).toBeGreaterThan(0);
      for (const section of sections) {
        const { container, unmount } = render(
          <SectionView section={section} context={context} />,
        );
        expect(
          container.innerHTML,
          `${section.type}/${section.variant}`,
        ).not.toBe("");
        await expectNoA11yViolations(container, { iframes: false });
        unmount();
      }
    },
  );
});
