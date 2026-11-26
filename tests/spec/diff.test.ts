import { describe, expect, it } from "vitest";
import { stampRevision } from "@/crm/sites";
import {
  REVISION_META_KEYS,
  diffSpecs,
  isSpecDiffEmpty,
  siteSpecSchema,
  type SiteSpec,
  type SpecDiff,
} from "@/spec";
import { at, deepFreeze, reverseKeys, validSpec, type Json } from "./helpers";
import { clip, example } from "./section-examples";

// ---------------------------------------------------------------------------
// Test specs. `build()` is the valid fixture grown to two pages and seven
// sections, an unused image and an unused form (so a test can remove them),
// and it is always validated, so no test can pass with an invalid spec.
//
//   page_home  (slug "")      sec_hero, sec_about, sec_services, sec_contact
//   page_about (slug "about") sec_faq, sec_cta, sec_footer
// ---------------------------------------------------------------------------

function build(edit?: (spec: Json) => void): SiteSpec {
  const spec = validSpec();
  (spec.mediaLibrary as Json[]).push(clip(), {
    id: "media_menu",
    kind: "image",
    url: "https://images.example.com/menu.jpg",
    alt: "The menu board",
    width: 800,
    height: 600,
  });
  (spec.forms as Json[]).push({
    id: "form_extra",
    fields: [{ id: "name", type: "text", label: "Name", required: false }],
    endpoint: "https://formspree.io/f/abc123",
    successMessage: "Thanks.",
  });
  spec.pages = [
    {
      id: "page_home",
      slug: "",
      title: "Home",
      sections: [
        example("hero"),
        example("about"),
        example("services"),
        example("contact"),
      ],
    },
    {
      id: "page_about",
      slug: "about",
      title: "About",
      sections: [example("faq"), example("cta"), example("footer")],
    },
  ];
  edit?.(spec);
  return siteSpecSchema.parse(spec);
}

/** The sections of page `p` (0 = home, 1 = about), to edit in place. */
const sections = (spec: Json, p: number) =>
  at(spec, "pages", p).sections as Json[];

/** One section by id, wherever it is. */
function section(spec: Json, id: string): Json {
  for (const page of spec.pages as Json[]) {
    const found = (page.sections as Json[]).find((s) => s.id === id);
    if (found) return found;
  }
  throw new Error(`No section ${id}`);
}

/** The `items` list of a section's content. */
const items = (spec: Json, id: string) =>
  (section(spec, id).content as Json).items as Json[];

const post = (id: string, title = id): Json => ({
  id,
  slug: id,
  title,
  date: "2026-11-01",
  author: "Ana",
  tags: [],
  excerpt: "",
  body: "Hello",
  status: "published",
});

/** Which parts of a diff say something, e.g. `["sections.moved"]`. */
function touched(diff: SpecDiff): string[] {
  const names: string[] = [];
  const list = (name: string, found: readonly unknown[]) => {
    if (found.length > 0) names.push(name);
  };
  list("meta", diff.meta);
  list("source", diff.source);
  list("design", diff.design);
  list("navigation", diff.navigation);
  list("blog.settings", diff.blog.settings);
  const collections = {
    pages: diff.pages,
    sections: diff.sections,
    mediaLibrary: diff.mediaLibrary,
    galleries: diff.galleries,
    "blog.posts": diff.blog.posts,
    forms: diff.forms,
    redirects: diff.redirects,
  };
  for (const [name, collection] of Object.entries(collections)) {
    for (const kind of ["added", "removed", "moved", "changed"] as const) {
      list(`${name}.${kind}`, collection[kind]);
    }
  }
  return names;
}

const home = { pageId: "page_home" };
const aboutPage = { pageId: "page_about" };

// ---------------------------------------------------------------------------

describe("diffSpecs: nothing changed", () => {
  it("gives an empty diff for identical specs, with every part present", () => {
    const spec = build();
    const diff = diffSpecs(spec, spec);
    const empty = { added: [], removed: [], moved: [], changed: [] };
    expect(diff).toStrictEqual({
      meta: [],
      source: [],
      design: [],
      pages: empty,
      sections: empty,
      mediaLibrary: empty,
      galleries: empty,
      blog: { posts: empty, settings: [] },
      navigation: [],
      forms: empty,
      redirects: empty,
    });
    expect(isSpecDiffEmpty(diff)).toBe(true);
  });

  it("gives an empty diff for two equal copies", () => {
    expect(isSpecDiffEmpty(diffSpecs(build(), build()))).toBe(true);
  });

  it("does not depend on the order of keys (jsonb reorders them)", () => {
    const spec = build();
    const reordered = siteSpecSchema.parse(reverseKeys(spec));
    expect(isSpecDiffEmpty(diffSpecs(spec, reordered))).toBe(true);
    expect(isSpecDiffEmpty(diffSpecs(reordered, spec))).toBe(true);
  });
});

describe("diffSpecs: revision fields (decision: ignored)", () => {
  const stamp = {
    version: 2,
    authorId: "00000000-0000-4000-8000-0000000000aa",
    now: new Date("2026-12-01T10:00:00.000Z"),
  };

  it("lists exactly the three fields the repository rewrites", () => {
    expect([...REVISION_META_KEYS].sort()).toEqual([
      "updatedAt",
      "updatedBy",
      "version",
    ]);
  });

  it("gives an empty diff when only the repository restamp differs", () => {
    const before = build();
    const after = siteSpecSchema.parse(stampRevision(before, stamp));
    // The restamp really changed all three fields.
    expect(after.meta.version).not.toBe(before.meta.version);
    expect(after.meta.updatedAt).not.toBe(before.meta.updatedAt);
    expect(after.meta.updatedBy).not.toBe(before.meta.updatedBy);
    const diff = diffSpecs(before, after);
    expect(diff.meta).toEqual([]);
    expect(isSpecDiffEmpty(diff)).toBe(true);
  });

  it("reports only the real change when a restamp comes with one", () => {
    const before = build();
    const edited = build((s) => (at(s, "meta").name = "Acme Bakery & Cafe"));
    const after = siteSpecSchema.parse(stampRevision(edited, stamp));
    expect(diffSpecs(before, after).meta).toEqual([
      {
        kind: "changed",
        path: ["name"],
        before: "Acme Bakery",
        after: "Acme Bakery & Cafe",
      },
    ]);
  });
});

describe("diffSpecs: sections", () => {
  it("reports an added section with its page and position", () => {
    const diff = diffSpecs(
      build(),
      build((s) => sections(s, 0).splice(1, 0, example("features"))),
    );
    expect(touched(diff)).toEqual(["sections.added"]);
    expect(diff.sections.added).toEqual([
      expect.objectContaining({
        id: "sec_features",
        type: "features",
        ...home,
        index: 1,
        section: example("features"),
      }),
    ]);
  });

  it("reports a removed section with its old page and position", () => {
    const diff = diffSpecs(
      build(),
      build((s) => sections(s, 0).splice(1, 1)),
    );
    expect(touched(diff)).toEqual(["sections.removed"]);
    expect(diff.sections.removed).toEqual([
      expect.objectContaining({
        id: "sec_about",
        type: "about",
        ...home,
        index: 1,
      }),
    ]);
  });

  it("reports a section moved within a page as one move, not removed plus added", () => {
    // hero to the end: [about, services, contact, hero]
    const diff = diffSpecs(
      build(),
      build((s) => sections(s, 0).push(sections(s, 0).shift()!)),
    );
    expect(touched(diff)).toEqual(["sections.moved"]);
    expect(diff.sections.moved).toEqual([
      {
        id: "sec_hero",
        type: "hero",
        from: { ...home, index: 0 },
        to: { ...home, index: 3 },
      },
    ]);
  });

  it("reports a swap of two neighbours as one move", () => {
    const diff = diffSpecs(
      build(),
      build((s) =>
        sections(s, 0).splice(0, 2, example("about"), example("hero")),
      ),
    );
    expect(diff.sections.moved).toEqual([
      expect.objectContaining({
        id: "sec_hero",
        from: { ...home, index: 0 },
        to: { ...home, index: 1 },
      }),
    ]);
    expect(diff.sections.added).toEqual([]);
    expect(diff.sections.removed).toEqual([]);
  });

  it("reports a section moved to another page as a move, not removed plus added", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const [services] = sections(s, 0).splice(2, 1);
        sections(s, 1).splice(1, 0, services!);
      }),
    );
    expect(touched(diff)).toEqual(["sections.moved"]);
    expect(diff.sections.moved).toEqual([
      {
        id: "sec_services",
        type: "services",
        from: { ...home, index: 2 },
        to: { ...aboutPage, index: 1 },
      },
    ]);
  });

  it("does not report neighbours as moved when a section is added, removed or leaves", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        sections(s, 0).splice(0, 1); // hero removed
        sections(s, 0).push(example("team")); // team added at the end
        const [cta] = sections(s, 1).splice(1, 1); // cta leaves for home
        sections(s, 0).splice(1, 0, cta!);
      }),
    );
    expect(diff.sections.moved.map((m) => m.id)).toEqual(["sec_cta"]);
    expect(diff.sections.removed.map((r) => r.id)).toEqual(["sec_hero"]);
    expect(diff.sections.added.map((a) => a.id)).toEqual(["sec_team"]);
  });

  it("lists a section that moved and changed in both lists", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const [hero] = sections(s, 0).splice(0, 1);
        (hero!.content as Json).heading = "New heading";
        sections(s, 0).push(hero!);
      }),
    );
    expect(diff.sections.moved.map((m) => m.id)).toEqual(["sec_hero"]);
    expect(diff.sections.changed).toEqual([
      expect.objectContaining({
        id: "sec_hero",
        index: 3,
        changes: [
          {
            kind: "changed",
            path: ["content", "heading"],
            before: "Fresh bread, every morning",
            after: "New heading",
          },
        ],
      }),
    ]);
  });

  it("does not report a section as moved when only its page was reordered", () => {
    const diff = diffSpecs(
      build(),
      build((s) => (s.pages as Json[]).reverse()),
    );
    expect(touched(diff)).toEqual(["pages.moved"]);
  });

  it("reports changed content paths, sorted, with before and after", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const hero = section(s, "sec_hero");
        (hero.content as Json).heading = "Bread";
        delete (hero.content as Json).subheading;
        hero.variant = "centered";
        hero.visible = false;
      }),
    );
    expect(touched(diff)).toEqual(["sections.changed"]);
    expect(diff.sections.changed).toEqual([
      {
        id: "sec_hero",
        type: "hero",
        ...home,
        index: 0,
        changes: [
          {
            kind: "changed",
            path: ["content", "heading"],
            before: "Fresh bread, every morning",
            after: "Bread",
          },
          {
            kind: "removed",
            path: ["content", "subheading"],
            before: "Baked on site from 5am.",
          },
          {
            kind: "changed",
            path: ["variant"],
            before: "split",
            after: "centered",
          },
          { kind: "changed", path: ["visible"], before: true, after: false },
        ],
      },
    ]);
  });

  it("reports an optional object that appears or disappears as one change", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const content = section(s, "sec_hero").content as Json;
        delete content.primaryButton;
        content.secondaryButton = {
          label: "Menu",
          target: { kind: "external", url: "https://example.com/menu" },
        };
      }),
    );
    const [changed] = diff.sections.changed;
    expect(changed!.changes.map((c) => [c.kind, c.path])).toEqual([
      ["removed", ["content", "primaryButton"]],
      ["changed", ["content", "secondaryButton", "label"]],
      ["removed", ["content", "secondaryButton", "target", "anchorId"]],
      ["changed", ["content", "secondaryButton", "target", "kind"]],
      ["added", ["content", "secondaryButton", "target", "url"]],
    ]);
  });

  it("reports a section whose media list changed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        section(s, "sec_about").media = ["media_hero", "media_menu"];
      }),
    );
    expect(diff.sections.changed[0]!.changes).toEqual([
      { kind: "added", path: ["media", 1], after: "media_menu" },
    ]);
  });

  it("orders results by the newer spec, whatever order the edits were made in", () => {
    const edit = (s: Json, ids: string[]) =>
      ids.forEach((id) => {
        const content = section(s, id).content as Json;
        content.heading = `${id} edited`;
      });
    const ids = ["sec_hero", "sec_about", "sec_services", "sec_faq", "sec_cta"];
    const forward = diffSpecs(
      build(),
      build((s) => edit(s, ids)),
    );
    const backward = diffSpecs(
      build(),
      build((s) => edit(s, [...ids].reverse())),
    );
    expect(forward.sections.changed.map((c) => c.id)).toEqual(ids);
    expect(backward).toStrictEqual(forward);
  });
});

describe("diffSpecs: list items inside a section", () => {
  it("reports an item inserted at the top as one added item", () => {
    const diff = diffSpecs(
      build(),
      build((s) =>
        items(s, "sec_faq").unshift({
          question: "Gluten free?",
          answer: "No.",
        }),
      ),
    );
    expect(diff.sections.changed[0]!.changes).toEqual([
      {
        kind: "added",
        path: ["content", "items", 0],
        after: { question: "Gluten free?", answer: "No." },
      },
    ]);
  });

  it("reports an item removed from the top as one removed item", () => {
    const diff = diffSpecs(
      build(),
      build((s) => items(s, "sec_faq").shift()),
    );
    expect(diff.sections.changed[0]!.changes).toEqual([
      {
        kind: "removed",
        path: ["content", "items", 0],
        before: { question: "Do you deliver?", answer: "Yes, within 5 miles." },
      },
    ]);
  });

  it("reports an edited item by the field that changed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        items(s, "sec_faq")[1]!.answer = "Only the sourdough.";
      }),
    );
    expect(diff.sections.changed[0]!.changes).toEqual([
      {
        kind: "changed",
        path: ["content", "items", 1, "answer"],
        before: "Most of the bread is.",
        after: "Only the sourdough.",
      },
    ]);
  });

  it("keeps edit paths on the new position when an item was also inserted", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const list = items(s, "sec_faq");
        list[1]!.answer = "Only the sourdough.";
        list.unshift({ question: "Gluten free?", answer: "No." });
      }),
    );
    expect(
      diff.sections.changed[0]!.changes.map((c) => [c.kind, c.path]),
    ).toEqual([
      ["added", ["content", "items", 0]],
      ["changed", ["content", "items", 2, "answer"]],
    ]);
  });

  it("shows a reordered list as an item removed and added again (items have no identity)", () => {
    const diff = diffSpecs(
      build(),
      build((s) => items(s, "sec_faq").reverse()),
    );
    expect(
      diff.sections.changed[0]!.changes.map((c) => [c.kind, c.path]).sort(),
    ).toEqual([
      ["added", ["content", "items", 1]],
      ["removed", ["content", "items", 0]],
    ]);
  });

  it("reports a list of strings the same way", () => {
    const diff = diffSpecs(
      build((s) => {
        const pricing = example("pricing");
        sections(s, 1).push(pricing);
      }),
      build((s) => {
        const pricing = example("pricing");
        const plans = (pricing.content as Json).plans as Json[];
        (plans[0]!.features as string[]).splice(1, 0, "Free jam");
        sections(s, 1).push(pricing);
      }),
    );
    expect(diff.sections.changed[0]!.changes).toEqual([
      {
        kind: "added",
        path: ["content", "plans", 0, "features", 1],
        after: "Free jam",
      },
    ]);
  });
});

describe("diffSpecs: pages", () => {
  it("reports an added page without its sections, which are added sections", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        (s.pages as Json[]).push({
          id: "page_team",
          slug: "team",
          title: "Team",
          sections: [example("team")],
        });
      }),
    );
    expect(touched(diff)).toEqual(["pages.added", "sections.added"]);
    expect(diff.pages.added).toEqual([
      {
        id: "page_team",
        index: 2,
        value: { id: "page_team", slug: "team", title: "Team" },
      },
    ]);
    expect(diff.sections.added).toEqual([
      expect.objectContaining({
        id: "sec_team",
        pageId: "page_team",
        index: 0,
      }),
    ]);
  });

  it("reports a removed page, and its sections as removed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => (s.pages as Json[]).pop()),
    );
    expect(diff.pages.removed).toEqual([
      {
        id: "page_about",
        index: 1,
        value: { id: "page_about", slug: "about", title: "About" },
      },
    ]);
    expect(diff.sections.removed.map((r) => r.id)).toEqual([
      "sec_faq",
      "sec_cta",
      "sec_footer",
    ]);
    expect(diff.pages.moved).toEqual([]);
  });

  it("reports reordered pages", () => {
    const diff = diffSpecs(
      build(),
      build((s) => (s.pages as Json[]).reverse()),
    );
    expect(diff.pages.moved).toEqual([{ id: "page_home", from: 0, to: 1 }]);
    expect(touched(diff)).toEqual(["pages.moved"]);
  });

  it("reports a changed page title, slug and seo", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const page = at(s, "pages", 1);
        page.title = "About us";
        page.slug = "about-us";
        page.seo = { title: "About Acme", noIndex: true };
      }),
    );
    expect(touched(diff)).toEqual(["pages.changed"]);
    expect(diff.pages.changed).toEqual([
      {
        id: "page_about",
        changes: [
          {
            kind: "added",
            path: ["seo"],
            after: { title: "About Acme", noIndex: true },
          },
          {
            kind: "changed",
            path: ["slug"],
            before: "about",
            after: "about-us",
          },
          {
            kind: "changed",
            path: ["title"],
            before: "About",
            after: "About us",
          },
        ],
      },
    ]);
  });

  it("does not report a page as changed when only its sections changed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        (section(s, "sec_faq").content as Json).heading = "FAQ";
      }),
    );
    expect(touched(diff)).toEqual(["sections.changed"]);
  });
});

describe("diffSpecs: design", () => {
  it("reports changed tokens by path", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const tokens = at(s, "design", "tokens");
        at(tokens, "colors").primary = "#ff0000";
        at(tokens, "fonts", "heading").family = "Lora";
        tokens.radius = "lg";
        at(tokens, "typeScale").fluid = false;
      }),
    );
    expect(touched(diff)).toEqual(["design"]);
    expect(diff.design).toEqual([
      {
        kind: "changed",
        path: ["tokens", "colors", "primary"],
        before: "#1a73e8",
        after: "#ff0000",
      },
      {
        kind: "changed",
        path: ["tokens", "fonts", "heading", "family"],
        before: "Playfair Display",
        after: "Lora",
      },
      {
        kind: "changed",
        path: ["tokens", "radius"],
        before: "md",
        after: "lg",
      },
      {
        kind: "changed",
        path: ["tokens", "typeScale", "fluid"],
        before: true,
        after: false,
      },
    ]);
  });

  it("reports the template and a DESIGN.md that appears", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const design = at(s, "design");
        design.template = "bakery";
        design.designMd = { guidelines: ["Warm tones"] };
      }),
    );
    expect(diff.design).toEqual([
      {
        kind: "added",
        path: ["designMd"],
        after: { guidelines: ["Warm tones"] },
      },
      {
        kind: "changed",
        path: ["template"],
        before: "custom",
        after: "bakery",
      },
    ]);
  });

  it("reports an added list item in design.designMd at its position", () => {
    // P2.1 pinned the spacing scale to one fixed tuple, so it can no longer
    // grow; designMd (free-form JSON) is the list left in the design block.
    const withGuidelines = (extra: string[]) =>
      build((s) => {
        at(s, "design").designMd = { guidelines: ["Lots of space", ...extra] };
      });
    const diff = diffSpecs(withGuidelines([]), withGuidelines(["One accent"]));
    expect(diff.design).toEqual([
      {
        kind: "added",
        path: ["designMd", "guidelines", 1],
        after: "One accent",
      },
    ]);
  });

  it("reports a changed token by its path", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const tokens = at(s, "design", "tokens");
        at(tokens, "typeScale").ratio = 1.333;
        tokens.motion = "none";
      }),
    );
    expect(diff.design).toEqual([
      {
        kind: "changed",
        path: ["tokens", "motion"],
        before: "subtle",
        after: "none",
      },
      {
        kind: "changed",
        path: ["tokens", "typeScale", "ratio"],
        before: 1.25,
        after: 1.333,
      },
    ]);
  });
});

describe("diffSpecs: media library, galleries, blog", () => {
  const image = (id: string): Json => ({
    id,
    kind: "image",
    url: `https://images.example.com/${id}.jpg`,
    alt: id,
    width: 100,
    height: 100,
  });

  it("reports media added, removed and changed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const library = s.mediaLibrary as Json[];
        library.find((m) => m.id === "media_menu")!.alt = "A new menu board";
        library.splice(
          library.findIndex((m) => m.id === "media_clip"),
          1,
        );
        library.push(image("media_new"));
      }),
    );
    expect(diff.mediaLibrary.added).toEqual([
      expect.objectContaining({ id: "media_new", index: 2 }),
    ]);
    expect(diff.mediaLibrary.removed).toEqual([
      expect.objectContaining({ id: "media_clip", index: 1 }),
    ]);
    expect(diff.mediaLibrary.changed).toEqual([
      {
        id: "media_menu",
        changes: [
          {
            kind: "changed",
            path: ["alt"],
            before: "The menu board",
            after: "A new menu board",
          },
        ],
      },
    ]);
    expect(diff.mediaLibrary.moved).toEqual([]);
  });

  it("reports a media item that moved in the library", () => {
    const diff = diffSpecs(
      build(),
      build((s) => (s.mediaLibrary as Json[]).reverse()),
    );
    expect(touched(diff)).toEqual(["mediaLibrary.moved"]);
  });

  it("reports gallery items and captions by path", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const gallery = (s.galleries as Json[])[0]!;
        const list = gallery.items as Json[];
        list[0]!.caption = "Yesterday's bake";
        list.push({ mediaId: "media_menu" });
      }),
    );
    expect(diff.galleries.changed).toEqual([
      {
        id: "gal_bread",
        changes: [
          {
            kind: "changed",
            path: ["items", 0, "caption"],
            before: "Today's bake",
            after: "Yesterday's bake",
          },
          {
            kind: "added",
            path: ["items", 1],
            after: { mediaId: "media_menu" },
          },
        ],
      },
    ]);
  });

  it("reports galleries added and removed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        s.galleries = [{ id: "gal_new", items: [] }];
      }),
    );
    expect(diff.galleries.added.map((g) => g.id)).toEqual(["gal_new"]);
    expect(diff.galleries.removed.map((g) => g.id)).toEqual(["gal_bread"]);
  });

  it("reports blog posts added, removed, changed and reordered, and settings", () => {
    const before = build((s) => {
      at(s, "blog").posts = [post("a"), post("b"), post("c")];
    });
    const after = build((s) => {
      const blog = at(s, "blog");
      blog.posts = [post("c"), post("a", "A, retitled"), post("d")];
      at(blog, "settings").postsPerPage = 5;
    });
    const diff = diffSpecs(before, after);
    expect(diff.blog.posts.added).toEqual([
      expect.objectContaining({ id: "d", index: 2 }),
    ]);
    expect(diff.blog.posts.removed).toEqual([
      expect.objectContaining({ id: "b", index: 1 }),
    ]);
    expect(diff.blog.posts.changed).toEqual([
      {
        id: "a",
        changes: [
          {
            kind: "changed",
            path: ["title"],
            before: "a",
            after: "A, retitled",
          },
        ],
      },
    ]);
    // a and c swapped places (b left, d arrived, which are not moves): one
    // of the two is reported, the one outside the longest unchanged run.
    expect(diff.blog.posts.moved).toEqual([{ id: "a", from: 0, to: 1 }]);
    expect(diff.blog.settings).toEqual([
      { kind: "changed", path: ["postsPerPage"], before: 10, after: 5 },
    ]);
  });

  it("reports a blog category added", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        (at(s, "blog", "settings").categories as string[]).push("News");
      }),
    );
    expect(diff.blog.settings).toEqual([
      { kind: "added", path: ["categories", 0], after: "News" },
    ]);
  });
});

describe("diffSpecs: navigation, forms, redirects", () => {
  it("reports a link inserted at the front as one added link", () => {
    const diff = diffSpecs(
      build(),
      build((s) =>
        (at(s, "navigation").header as Json[]).unshift({
          label: "About",
          target: { kind: "page", pageId: "page_about" },
        }),
      ),
    );
    expect(diff.navigation).toEqual([
      {
        kind: "added",
        path: ["header", 0],
        after: {
          label: "About",
          target: { kind: "page", pageId: "page_about" },
        },
      },
    ]);
  });

  it("reports an edited link label and a removed footer link", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const nav = at(s, "navigation");
        (nav.header as Json[])[0]!.label = "Start";
        (nav.footer as Json[]).pop();
      }),
    );
    expect(diff.navigation).toEqual([
      {
        kind: "removed",
        path: ["footer", 0],
        before: {
          label: "Instagram",
          target: { kind: "external", url: "https://instagram.com/acmebakery" },
        },
      },
      {
        kind: "changed",
        path: ["header", 0, "label"],
        before: "Home",
        after: "Start",
      },
    ]);
  });

  it("reports a form's endpoint and fields", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const form = (s.forms as Json[]).find((f) => f.id === "form_contact")!;
        form.endpoint = "https://formspree.io/f/xyz789";
        (form.fields as Json[]).push({
          id: "phone",
          type: "tel",
          label: "Phone",
          required: false,
        });
      }),
    );
    expect(touched(diff)).toEqual(["forms.changed"]);
    expect(diff.forms.changed).toEqual([
      {
        id: "form_contact",
        changes: [
          {
            kind: "changed",
            path: ["endpoint"],
            before: "https://api.web3forms.com/submit",
            after: "https://formspree.io/f/xyz789",
          },
          {
            kind: "added",
            path: ["fields", 2],
            after: {
              id: "phone",
              type: "tel",
              label: "Phone",
              required: false,
            },
          },
        ],
      },
    ]);
  });

  it("reports forms added and removed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const forms = s.forms as Json[];
        forms.splice(1, 1); // form_extra
        forms.push({
          id: "form_news",
          fields: [
            { id: "email", type: "email", label: "Email", required: true },
          ],
          endpoint: "https://formspree.io/f/news",
          successMessage: "Subscribed.",
        });
      }),
    );
    expect(diff.forms.added.map((f) => f.id)).toEqual(["form_news"]);
    expect(diff.forms.removed.map((f) => f.id)).toEqual(["form_extra"]);
  });

  it("matches redirects by their `from` path", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const redirects = s.redirects as Json[];
        redirects[0]!.to = "/menu-new";
        redirects.push({ from: "/old-shop", to: "/shop" });
      }),
    );
    expect(diff.redirects.changed).toEqual([
      {
        id: "/old-menu",
        changes: [
          {
            kind: "changed",
            path: ["to"],
            before: "/menu",
            after: "/menu-new",
          },
        ],
      },
    ]);
    expect(diff.redirects.added).toEqual([
      { id: "/old-shop", index: 1, value: { from: "/old-shop", to: "/shop" } },
    ]);
    expect(diff.redirects.removed).toEqual([]);
  });

  it("reports a redirect removed", () => {
    const diff = diffSpecs(
      build(),
      build((s) => (s.redirects as Json[]).pop()),
    );
    expect(diff.redirects.removed).toEqual([
      { id: "/old-menu", index: 0, value: { from: "/old-menu", to: "/menu" } },
    ]);
  });
});

describe("diffSpecs: the rest of meta and source", () => {
  it("reports changes to meta except the revision fields", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        const meta = at(s, "meta");
        meta.name = "Acme Bakery & Cafe";
        meta.status = "in_review";
        meta.domain = "acmebakery.example";
        delete at(meta, "seo").ogImage;
        at(meta, "seo").description = "Bread and coffee.";
        meta.favicon = "media_menu";
      }),
    );
    expect(touched(diff)).toEqual(["meta"]);
    expect(diff.meta).toEqual([
      { kind: "added", path: ["domain"], after: "acmebakery.example" },
      { kind: "added", path: ["favicon"], after: "media_menu" },
      {
        kind: "changed",
        path: ["name"],
        before: "Acme Bakery",
        after: "Acme Bakery & Cafe",
      },
      {
        kind: "changed",
        path: ["seo", "description"],
        before: "Fresh bread and pastries baked every morning.",
        after: "Bread and coffee.",
      },
      { kind: "removed", path: ["seo", "ogImage"], before: "media_hero" },
      {
        kind: "changed",
        path: ["status"],
        before: "draft",
        after: "in_review",
      },
    ]);
  });

  it("reports a change of source", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        s.source = { origin: "url", sourceUrl: "https://acme.example" };
      }),
    );
    expect(touched(diff)).toEqual(["source"]);
    expect(diff.source.map((c) => [c.kind, c.path])).toEqual([
      ["changed", ["origin"]],
      ["removed", ["questionnaireAnswers"]],
      ["added", ["sourceUrl"]],
    ]);
  });

  it("reports an edited questionnaire answer", () => {
    const diff = diffSpecs(
      build(),
      build((s) => {
        at(s, "source", "questionnaireAnswers").tone = "formal";
      }),
    );
    expect(diff.source).toEqual([
      {
        kind: "changed",
        path: ["questionnaireAnswers", "tone"],
        before: "warm",
        after: "formal",
      },
    ]);
  });
});

describe("diffSpecs: guarantees", () => {
  /** A spec changed in a bit of everything. */
  const changed = () =>
    build((s) => {
      at(s, "meta").name = "Renamed";
      at(s, "design", "tokens", "colors").primary = "#ff0000";
      sections(s, 0).push(sections(s, 0).shift()!);
      items(s, "sec_faq").unshift({ question: "New?", answer: "Yes." });
      (s.pages as Json[]).reverse();
      (s.redirects as Json[]).push({ from: "/x", to: "/y" });
    });

  it("never mutates its inputs", () => {
    const before = build();
    const after = changed();
    const snapshots = [structuredClone(before), structuredClone(after)];
    deepFreeze(before);
    deepFreeze(after);
    // A write to a frozen object throws in strict mode, so this would fail loudly.
    const diff = diffSpecs(before, after);
    expect(touched(diff).length).toBeGreaterThan(5);
    expect(before).toStrictEqual(snapshots[0]);
    expect(after).toStrictEqual(snapshots[1]);
  });

  it("returns copies: editing the result does not touch the specs", () => {
    const before = build();
    const after = changed();
    const snapshots = [structuredClone(before), structuredClone(after)];
    const diff = diffSpecs(before, after);
    const added = diff.sections.changed.find((c) => c.id === "sec_faq")!;
    const change = added.changes[0]!;
    if (change.kind === "added")
      (change.after as { question: string }).question = "X";
    diff.pages.added.length = 0;
    diff.design[0]!.path.push("junk");
    expect(before).toStrictEqual(snapshots[0]);
    expect(after).toStrictEqual(snapshots[1]);
  });

  it("returns plain JSON that survives a round trip", () => {
    const diff = diffSpecs(build(), changed());
    expect(JSON.parse(JSON.stringify(diff))).toStrictEqual(diff);
  });

  it("is deterministic and independent of key order", () => {
    const first = diffSpecs(build(), changed());
    const again = diffSpecs(build(), changed());
    const reversed = diffSpecs(
      siteSpecSchema.parse(reverseKeys(build())),
      siteSpecSchema.parse(reverseKeys(changed())),
    );
    expect(again).toStrictEqual(first);
    expect(reversed).toStrictEqual(first);
  });

  it("turns added into removed when the specs are swapped", () => {
    const a = build();
    const b = build((s) => {
      sections(s, 0).splice(1, 0, example("features"));
      (s.pages as Json[]).pop();
    });
    const forward = diffSpecs(a, b);
    const backward = diffSpecs(b, a);
    expect(forward.sections.added.map((x) => x.id)).toEqual(
      expect.arrayContaining(backward.sections.removed.map((x) => x.id)),
    );
    expect(backward.sections.added.map((x) => x.id).sort()).toEqual(
      forward.sections.removed.map((x) => x.id).sort(),
    );
    expect(backward.pages.added.map((x) => x.id)).toEqual(
      forward.pages.removed.map((x) => x.id),
    );
  });

  it("copes with long lists", () => {
    const many = (extra?: Json) =>
      build((s) => {
        const list = items(s, "sec_faq");
        for (let i = 0; i < 400; i++) {
          list.push({ question: `Question ${i}?`, answer: `Answer ${i}.` });
        }
        if (extra) list.splice(200, 0, extra);
      });
    const diff = diffSpecs(
      many(),
      many({ question: "Inserted?", answer: "Yes." }),
    );
    expect(diff.sections.changed[0]!.changes).toEqual([
      {
        kind: "added",
        path: ["content", "items", 200],
        after: { question: "Inserted?", answer: "Yes." },
      },
    ]);
  });
});
