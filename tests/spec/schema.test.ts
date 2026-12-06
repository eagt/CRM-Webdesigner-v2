import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION, siteSpecSchema, specBlocks } from "@/spec";
import { at, brokenSpec, validSpec, type Json } from "./helpers";

/** Paths of every issue, joined with dots, for readable assertions. */
function issuePaths(input: unknown): string[] {
  const result = siteSpecSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.path.join("."));
}

function expectRejectedAt(input: unknown, path: string) {
  expect(siteSpecSchema.safeParse(input).success).toBe(false);
  expect(issuePaths(input)).toContain(path);
}

describe("valid specs", () => {
  it("parses the small fixture and returns it unchanged", () => {
    const spec = validSpec();
    const result = siteSpecSchema.safeParse(spec);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(spec);
  });

  it("parses a minimal spec: one empty page, every optional key left out", () => {
    const spec = brokenSpec((s) => {
      delete at(s, "meta").domain;
      delete at(s, "meta").favicon;
      delete at(s, "meta", "seo").ogImage;
      delete at(s, "design").designMd;
      s.source = { origin: "url", sourceUrl: "https://example.com/" };
      s.pages = [{ id: "p1", slug: "", title: "Home", sections: [] }];
      s.mediaLibrary = [];
      s.galleries = [];
      at(s, "blog").posts = [];
      s.navigation = { header: [], footer: [] };
      s.forms = [];
      s.redirects = [];
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("accepts a url source, a custom domain, a blog post and a design.md", () => {
    const spec = brokenSpec((s) => {
      s.source = { origin: "url", sourceUrl: "https://old-site.example/" };
      at(s, "meta").domain = "www.acme-bakery.co.uk";
      at(s, "design").designMd = { guidelines: ["Use plenty of whitespace"] };
      at(s, "blog").posts = [
        {
          id: "post_1",
          slug: "sourdough-basics",
          title: "Sourdough basics",
          date: "2026-11-20",
          author: "Ana",
          tags: ["bread"],
          excerpt: "Start here.",
          cover: "media_hero",
          body: "# Hello\n\nMarkdown body.",
          status: "published",
        },
      ];
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("accepts nested page slugs and root-relative media paths", () => {
    const spec = brokenSpec((s) => {
      at(s, "pages", 0).slug = "services/web-design";
      at(s, "mediaLibrary", 0).url = "/media/hero.jpg";
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});

describe("every key is required unless marked optional (no defaults)", () => {
  it.each([
    "schemaVersion",
    "meta",
    "source",
    "design",
    "pages",
    "mediaLibrary",
    "galleries",
    "blog",
    "navigation",
    "forms",
    "redirects",
  ])("rejects a spec without %s", (key) => {
    const spec = brokenSpec((s) => {
      delete s[key];
    });
    expectRejectedAt(spec, key);
  });

  it.each([null, undefined, "spec", 42, []])("rejects %j", (input) => {
    expect(siteSpecSchema.safeParse(input).success).toBe(false);
  });
});

describe("schemaVersion", () => {
  it("is the current version in the fixture, and separate from meta.version", () => {
    const spec = validSpec();
    expect(spec.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(at(spec, "meta")).toHaveProperty("version");
    expect(at(spec, "meta")).not.toHaveProperty("schemaVersion");
  });

  it.each([
    0,
    CURRENT_SCHEMA_VERSION - 1,
    CURRENT_SCHEMA_VERSION + 1,
    "1",
    1.5,
    null,
    true,
  ])(
    "rejects schemaVersion %j (the schema only accepts the current version)",
    (value) => {
      const spec = brokenSpec((s) => {
        s.schemaVersion = value;
      });
      expectRejectedAt(spec, "schemaVersion");
    },
  );

  it("does not accept the schema version inside meta", () => {
    const spec = brokenSpec((s) => {
      at(s, "meta").schemaVersion = CURRENT_SCHEMA_VERSION;
    });
    expectRejectedAt(spec, "meta");
  });
});

describe("unknown keys are rejected, not stripped", () => {
  it("rejects an unknown top-level key", () => {
    const spec = brokenSpec((s) => {
      s.schemaVerison = 1;
    });
    const result = siteSpecSchema.safeParse(spec);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.code).toBe("unrecognized_keys");
  });

  it.each([
    ["meta", ["meta"]],
    ["meta.seo", ["meta", "seo"]],
    ["source", ["source"]],
    ["design", ["design"]],
    ["design.tokens", ["design", "tokens"]],
    ["design.tokens.colors", ["design", "tokens", "colors"]],
    ["a page", ["pages", 0]],
    ["a section", ["pages", 0, "sections", 0]],
    ["a media item", ["mediaLibrary", 0]],
    ["a gallery", ["galleries", 0]],
    ["a gallery item", ["galleries", 0, "items", 0]],
    ["blog", ["blog"]],
    ["blog.settings", ["blog", "settings"]],
    ["navigation", ["navigation"]],
    ["a nav link", ["navigation", "header", 0]],
    ["a form", ["forms", 0]],
    ["a form field", ["forms", 0, "fields", 0]],
    ["a redirect", ["redirects", 0]],
  ])("rejects an unknown key inside %s", (_name, path) => {
    const spec = brokenSpec((s) => {
      at(s, ...path).extra = true;
    });
    const result = siteSpecSchema.safeParse(spec);
    expect(result.success).toBe(false);
    const issue = result.error?.issues.find(
      (i) => i.code === "unrecognized_keys",
    );
    expect(issue?.path.join(".")).toBe(path.join("."));
  });

  it("rejects content keys the section type does not define (content is no longer open)", () => {
    const spec = brokenSpec((s) => {
      at(s, "pages", 0, "sections", 0).content = {
        heading: "Fresh bread, every morning",
        anything: { goes: [1, "two", null] },
      };
    });
    const result = siteSpecSchema.safeParse(spec);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.code).toBe("unrecognized_keys");
    expect(result.error?.issues[0]?.path.join(".")).toBe(
      "pages.0.sections.0.content",
    );
  });

  it("rejects non-JSON values inside section content", () => {
    const spec = brokenSpec((s) => {
      at(s, "pages", 0, "sections", 0).content = { heading: new Date() };
    });
    expectRejectedAt(spec, "pages.0.sections.0.content.heading");
  });
});

describe("meta rejects bad input", () => {
  it.each([
    ["an empty name", ["name"], ""],
    ["an unknown status", ["status"], "archived"],
    ["a malformed language", ["language"], "English"],
    ["a version of 0", ["version"], 0],
    ["a fractional version", ["version"], 1.5],
    ["a non-ISO updatedAt", ["updatedAt"], "yesterday"],
    ["an id with spaces", ["id"], "my site"],
    ["a domain with a scheme", ["domain"], "https://example.com"],
    ["an empty title template", ["seo", "titleTemplate"], ""],
  ])("rejects %s", (_name, path, value) => {
    const spec = brokenSpec((s) => {
      const parent = at(s, "meta", ...path.slice(0, -1));
      parent[path[path.length - 1]!] = value;
    });
    expectRejectedAt(spec, ["meta", ...path].join("."));
  });
});

describe("source rejects bad input", () => {
  it.each([
    ["an unknown origin", { origin: "csv" }, "source.origin"],
    ["a url source without sourceUrl", { origin: "url" }, "source.sourceUrl"],
    [
      "a url source with a non-http url",
      { origin: "url", sourceUrl: "ftp://x.example" },
      "source.sourceUrl",
    ],
    [
      "a url source with plain text",
      { origin: "url", sourceUrl: "example" },
      "source.sourceUrl",
    ],
    [
      "a questionnaire source without answers",
      { origin: "questionnaire" },
      "source.questionnaireAnswers",
    ],
    [
      "a url source carrying questionnaire answers",
      {
        origin: "url",
        sourceUrl: "https://a.example",
        questionnaireAnswers: {},
      },
      "source",
    ],
  ])("rejects %s", (_name, source, path) => {
    expectRejectedAt(
      brokenSpec((s) => (s.source = source)),
      path,
    );
  });
});

describe("design rejects bad input", () => {
  it.each([
    ["a colour that is not hex", ["tokens", "colors", "primary"], "blue"],
    ["a 3-digit hex colour", ["tokens", "colors", "text"], "#fff"],
    ["a bad state colour", ["tokens", "colors", "states", "error"], "red"],
    [
      "an unknown font source",
      ["tokens", "fonts", "body", "source"],
      "typekit",
    ],
    ["an empty font family", ["tokens", "fonts", "heading", "family"], ""],
    ["body text under 16px", ["tokens", "typeScale", "baseSize"], 15],
    ["a type ratio under 1", ["tokens", "typeScale", "ratio"], 0.9],
    ["a non-boolean fluid flag", ["tokens", "typeScale", "fluid"], "yes"],
    ["an empty spacing scale", ["tokens", "spacing", "scale"], []],
    [
      "a spacing scale that does not increase",
      ["tokens", "spacing", "scale"],
      [4, 16, 8],
    ],
    [
      "a spacing scale with a fractional step",
      ["tokens", "spacing", "scale"],
      [4.5, 8, 16, 24, 32, 48, 64, 96],
    ],
    ["a raw CSS radius", ["tokens", "radius"], "12px"],
    ["an unknown shadow", ["tokens", "shadows"], "huge"],
    ["an unknown button style", ["tokens", "buttonStyle"], "neon"],
    ["an empty template", ["template"], ""],
    ["a design.md that is not an object", ["designMd"], "# text"],
  ])("rejects %s", (_name, path, value) => {
    const spec = brokenSpec((s) => {
      const parent = at(s, "design", ...path.slice(0, -1));
      parent[path[path.length - 1]!] = value;
    });
    expectRejectedAt(spec, ["design", ...path].join("."));
  });
});

describe("pages and sections reject bad input", () => {
  it("rejects a site with no pages", () => {
    expectRejectedAt(
      brokenSpec((s) => (s.pages = [])),
      "pages",
    );
  });

  it.each([
    ["uppercase letters", "About"],
    ["a leading slash", "/about"],
    ["a trailing slash", "about/"],
    ["spaces", "about us"],
    ["a double slash", "a//b"],
    ["an underscore", "about_us"],
  ])("rejects a page slug with %s", (_name, slug) => {
    expectRejectedAt(
      brokenSpec((s) => (at(s, "pages", 0).slug = slug)),
      "pages.0.slug",
    );
  });

  it.each([
    ["an empty page title", ["title"], ""],
    ["a missing sections array", ["sections"], undefined],
    [
      "a section type that is not camelCase",
      ["sections", 0, "type"],
      "Hero Banner",
    ],
    ["an empty variant", ["sections", 0, "variant"], ""],
    ["a non-object content", ["sections", 0, "content"], "text"],
    ["a section without a visible flag", ["sections", 0, "visible"], undefined],
    ["an anchor id starting with a digit", ["sections", 0, "anchorId"], "1st"],
    ["a section media entry that is a number", ["sections", 0, "media", 0], 1],
  ])("rejects %s", (_name, path, value) => {
    const spec = brokenSpec((s) => {
      const parent = at(s, "pages", 0, ...path.slice(0, -1));
      parent[path[path.length - 1]!] = value;
    });
    expectRejectedAt(spec, ["pages", 0, ...path].join("."));
  });
});

describe("page SEO overrides", () => {
  it("rejects an empty title override", () => {
    const spec = brokenSpec((s) => {
      at(s, "pages", 0).seo = { title: "" };
    });
    expectRejectedAt(spec, "pages.0.seo.title");
  });

  it("accepts a partial override and rejects an unknown key", () => {
    const ok = brokenSpec((s) => {
      at(s, "pages", 0).seo = { description: "About us", noIndex: true };
    });
    expect(siteSpecSchema.safeParse(ok).success).toBe(true);
    const bad = brokenSpec((s) => {
      at(s, "pages", 0).seo = { robots: "noindex" };
    });
    expectRejectedAt(bad, "pages.0.seo");
  });
});

describe("mediaLibrary rejects bad input", () => {
  it.each([
    ["an empty alt text", "alt", ""],
    ["a missing alt text", "alt", undefined],
    ["a zero width", "width", 0],
    ["a fractional height", "height", 10.5],
    ["a protocol-relative url", "url", "//cdn.example.com/a.jpg"],
    ["a non-http url", "url", "javascript:alert(1)"],
    ["an empty licence note", "licenceNote", ""],
  ])("rejects %s", (_name, key, value) => {
    const spec = brokenSpec((s) => {
      at(s, "mediaLibrary", 0)[key] = value;
    });
    expectRejectedAt(spec, `mediaLibrary.0.${key}`);
  });
});

describe("galleries reject bad input", () => {
  it("rejects an item without a media id", () => {
    const spec = brokenSpec((s) => {
      at(s, "galleries", 0).items = [{ caption: "x" }];
    });
    expectRejectedAt(spec, "galleries.0.items.0.mediaId");
  });

  it("rejects a non-array items list", () => {
    expectRejectedAt(
      brokenSpec((s) => (at(s, "galleries", 0).items = "a")),
      "galleries.0.items",
    );
  });
});

describe("blog rejects bad input", () => {
  const post = () => ({
    id: "post_1",
    slug: "hello",
    title: "Hello",
    date: "2026-11-20",
    author: "Ana",
    tags: [],
    excerpt: "",
    body: "",
    status: "draft",
  });

  it.each([
    ["a date with a time", "date", "2026-11-20T10:00:00Z"],
    ["an impossible date", "date", "2026-13-40"],
    ["an uppercase slug", "slug", "Hello"],
    ["an unknown status", "status", "scheduled"],
    ["an empty author", "author", ""],
    ["a body that is not a string", "body", null],
  ])("rejects a post with %s", (_name, key, value) => {
    const spec = brokenSpec((s) => {
      at(s, "blog").posts = [{ ...post(), [key]: value }];
    });
    expectRejectedAt(spec, `blog.posts.0.${key}`);
  });

  it("rejects a tag that is not a string", () => {
    const spec = brokenSpec((s) => {
      at(s, "blog").posts = [{ ...post(), tags: [1] }];
    });
    expectRejectedAt(spec, "blog.posts.0.tags.0");
  });

  it.each([
    ["zero posts per page", "postsPerPage", 0],
    ["a fractional posts per page", "postsPerPage", 2.5],
    ["a non-array categories list", "categories", "news"],
  ])("rejects settings with %s", (_name, key, value) => {
    const spec = brokenSpec((s) => {
      at(s, "blog", "settings")[key] = value;
    });
    expectRejectedAt(spec, `blog.settings.${key}`);
  });
});

describe("navigation rejects bad input", () => {
  it.each([
    [
      "an empty label",
      { label: "", target: { kind: "page", pageId: "page_home" } },
      "navigation.header.0.label",
    ],
    [
      "an unknown target kind",
      { label: "x", target: { kind: "mailto", url: "a@b.c" } },
      "navigation.header.0.target.kind",
    ],
    [
      "an external link that is not http",
      { label: "x", target: { kind: "external", url: "javascript:x" } },
      "navigation.header.0.target.url",
    ],
    [
      "a page link without pageId",
      { label: "x", target: { kind: "page" } },
      "navigation.header.0.target.pageId",
    ],
  ])("rejects %s", (_name, link, path) => {
    expectRejectedAt(
      brokenSpec((s) => (at(s, "navigation").header = [link])),
      path,
    );
  });

  it("rejects a missing footer", () => {
    expectRejectedAt(
      brokenSpec((s) => delete at(s, "navigation").footer),
      "navigation.footer",
    );
  });
});

/** A visible field of `valid-small`'s first form (its `name` in the page). */
const fieldIdOfFirstForm = "email";

describe("forms reject bad input", () => {
  it.each([
    ["no fields", "fields", [], "forms.0.fields"],
    ["an endpoint that is not a url", "endpoint", "submit", "forms.0.endpoint"],
    ["a non-http endpoint", "endpoint", "mailto:a@b.c", "forms.0.endpoint"],
    [
      "an empty success message",
      "successMessage",
      "",
      "forms.0.successMessage",
    ],
  ])("rejects a form with %s", (_name, key, value, path) => {
    expectRejectedAt(
      brokenSpec((s) => (at(s, "forms", 0)[key] = value)),
      path,
    );
  });

  it("accepts a form without extras and with hidden fields and a honeypot (P9.11)", () => {
    expect(siteSpecSchema.safeParse(validSpec()).success).toBe(true);
    const spec = brokenSpec((s) => {
      const form = at(s, "forms", 0);
      form.hiddenFields = { access_key: "abc-123", subject: "New enquiry" };
      form.honeypot = "_gotcha";
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it.each([
    ["a name with a space", { "bad name": "x" }, "hiddenFields.bad name"],
    ["a name starting with a digit", { "1key": "x" }, "hiddenFields.1key"],
    ["an empty name", { "": "x" }, "hiddenFields."],
    ["a non-string value", { key: 5 }, "hiddenFields.key"],
    [
      "a value over 500 characters",
      { key: "x".repeat(501) },
      "hiddenFields.key",
    ],
    [
      "more than 10 entries",
      Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, "v"])),
      "hiddenFields",
    ],
    [
      "the name of a visible field",
      { [fieldIdOfFirstForm]: "x" },
      "hiddenFields",
    ],
  ])("rejects hiddenFields with %s", (_name, value, path) => {
    expectRejectedAt(
      brokenSpec((s) => (at(s, "forms", 0).hiddenFields = value)),
      `forms.0.${path}`,
    );
  });

  it.each([
    ["a name with a space", "bad name"],
    ["an empty name", ""],
    ["the name of a visible field", fieldIdOfFirstForm],
  ])("rejects a honeypot with %s", (_name, value) => {
    expectRejectedAt(
      brokenSpec((s) => (at(s, "forms", 0).honeypot = value)),
      "forms.0.honeypot",
    );
  });

  it("rejects a honeypot that is also a hidden field", () => {
    expectRejectedAt(
      brokenSpec((s) => {
        at(s, "forms", 0).hiddenFields = { _gotcha: "x" };
        at(s, "forms", 0).honeypot = "_gotcha";
      }),
      "forms.0.honeypot",
    );
  });

  it("rejects an unknown field type", () => {
    const spec = brokenSpec((s) => {
      at(s, "forms", 0, "fields", 0).type = "file";
    });
    expectRejectedAt(spec, "forms.0.fields.0.type");
  });

  it("rejects a select field without options", () => {
    const spec = brokenSpec((s) => {
      at(s, "forms", 0).fields = [
        { id: "topic", type: "select", label: "Topic", required: false },
      ];
    });
    expectRejectedAt(spec, "forms.0.fields.0.options");
  });

  it("accepts a select field with options", () => {
    const spec = brokenSpec((s) => {
      at(s, "forms", 0).fields = [
        {
          id: "topic",
          type: "select",
          label: "Topic",
          required: false,
          options: ["Orders", "Press"],
        },
      ];
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});

describe("redirects reject bad input", () => {
  it.each([
    [
      "a from without a leading slash",
      { from: "old", to: "/new" },
      "redirects.0.from",
    ],
    [
      "a protocol-relative from",
      { from: "//evil.example", to: "/new" },
      "redirects.0.from",
    ],
    [
      "a to that is neither a path nor a url",
      { from: "/old", to: "new" },
      "redirects.0.to",
    ],
    ["a redirect to itself", { from: "/old", to: "/old" }, "redirects.0.to"],
    ["a missing to", { from: "/old" }, "redirects.0.to"],
  ])("rejects %s", (_name, redirect, path) => {
    expectRejectedAt(
      brokenSpec((s) => (s.redirects = [redirect])),
      path,
    );
  });

  it("accepts a redirect to another domain", () => {
    const spec = brokenSpec((s) => {
      s.redirects = [{ from: "/old", to: "https://new-domain.example/new" }];
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});

describe("cross-block rules", () => {
  it("rejects duplicate page ids and slugs", () => {
    const spec = brokenSpec((s) => {
      const home = at(s, "pages", 0);
      s.pages = [home, { ...structuredClone(home), sections: [] }];
    });
    const paths = issuePaths(spec);
    expect(paths).toContain("pages.0.id");
    expect(paths).toContain("pages.1.id");
    expect(paths).toContain("pages.0.slug");
    expect(paths).toContain("pages.1.slug");
  });

  it("rejects the same section id on two different pages", () => {
    const spec = brokenSpec((s) => {
      const section = at(s, "pages", 0, "sections", 0);
      s.pages = [
        at(s, "pages", 0),
        {
          id: "page_about",
          slug: "about",
          title: "About",
          sections: [structuredClone(section)],
        },
      ];
    });
    const paths = issuePaths(spec);
    expect(paths).toContain("pages.0.sections.0.id");
    expect(paths).toContain("pages.1.sections.0.id");
  });

  it.each([
    ["media ids", () => ["mediaLibrary"], "mediaLibrary.1.id"],
    ["gallery ids", () => ["galleries"], "galleries.1.id"],
    ["form ids", () => ["forms"], "forms.1.id"],
    ["redirect sources", () => ["redirects"], "redirects.1.from"],
  ])("rejects duplicate %s", (_name, collection, path) => {
    const spec = brokenSpec((s) => {
      const list = at(s, ...collection()) as unknown as unknown[];
      list.push(structuredClone(list[0]));
    });
    expect(issuePaths(spec)).toContain(path);
  });

  it("rejects duplicate blog post slugs", () => {
    const post = (id: string) => ({
      id,
      slug: "same",
      title: "T",
      date: "2026-01-01",
      author: "A",
      tags: [],
      excerpt: "",
      body: "",
      status: "draft",
    });
    const spec = brokenSpec((s) => {
      at(s, "blog").posts = [post("a"), post("b")];
    });
    expect(issuePaths(spec)).toContain("blog.posts.1.slug");
  });

  it.each([
    [
      "meta favicon",
      (s: Record<string, unknown>) => (at(s, "meta").favicon = "nope"),
      "meta.favicon",
    ],
    [
      "meta SEO og image",
      (s: Record<string, unknown>) => (at(s, "meta", "seo").ogImage = "nope"),
      "meta.seo.ogImage",
    ],
    [
      "a page SEO og image",
      (s: Record<string, unknown>) =>
        (at(s, "pages", 0).seo = { ogImage: "nope" }),
      "pages.0.seo.ogImage",
    ],
    [
      "a section media entry",
      (s: Record<string, unknown>) =>
        (at(s, "pages", 0, "sections", 0).media = ["nope"]),
      "pages.0.sections.0.media.0",
    ],
    [
      "a gallery item",
      (s: Record<string, unknown>) =>
        (at(s, "galleries", 0).items = [{ mediaId: "nope" }]),
      "galleries.0.items.0.mediaId",
    ],
    [
      "a blog post cover",
      (s: Record<string, unknown>) =>
        (at(s, "blog").posts = [
          {
            id: "p",
            slug: "p",
            title: "P",
            date: "2026-01-01",
            author: "A",
            tags: [],
            excerpt: "",
            body: "",
            status: "draft",
            cover: "nope",
          },
        ]),
      "blog.posts.0.cover",
    ],
  ])("rejects an unknown media id in %s", (_name, edit, path) => {
    expectRejectedAt(brokenSpec(edit), path);
  });

  it("rejects a navigation link to an unknown page", () => {
    const spec = brokenSpec((s) => {
      at(s, "navigation").footer = [
        { label: "x", target: { kind: "page", pageId: "page_missing" } },
      ];
    });
    expectRejectedAt(spec, "navigation.footer.0.target.pageId");
  });
});

describe("block schemas validate one block on their own", () => {
  it("accepts a valid block and rejects an invalid one", () => {
    const spec = validSpec();
    expect(specBlocks.meta.safeParse(spec.meta).success).toBe(true);
    expect(
      specBlocks.meta.safeParse({ ...(spec.meta as Json), status: "nope" })
        .success,
    ).toBe(false);
    expect(
      specBlocks.tokens.safeParse(at(spec, "design", "tokens")).success,
    ).toBe(true);
    expect(
      specBlocks.redirect.safeParse({ from: "old", to: "/new" }).success,
    ).toBe(false);
  });
});
