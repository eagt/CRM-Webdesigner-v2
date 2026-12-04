import { describe, expect, it } from "vitest";
import {
  sectionRefs,
  sectionSchema,
  sectionTypes,
  sectionVariants,
  siteSpecSchema,
  type Section,
  type SectionType,
} from "@/spec";
import { at, brokenSpec, type Json } from "./helpers";
import { example, exampleSections, specWithSection } from "./section-examples";

const SECTION = "pages.0.sections.0";

function issuePaths(input: unknown): string[] {
  const result = siteSpecSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join("."));
}

function expectRejectedAt(input: unknown, path: string) {
  expect(siteSpecSchema.safeParse(input).success).toBe(false);
  expect(issuePaths(input)).toContain(path);
}

/** Parse `edit(example(type))` inside a full spec. */
function withEdit(type: SectionType, edit: (section: Json) => void): Json {
  const section = example(type);
  edit(section);
  return specWithSection(section);
}

const content = (section: Json) => at(section, "content");

describe("the section types", () => {
  it("are the 12 core types of the brief, the blog's post list and custom sections", () => {
    expect([...sectionTypes]).toEqual([
      "hero",
      "about",
      "services",
      "features",
      "pricing",
      "testimonials",
      "team",
      "gallery",
      "faq",
      "contact",
      "cta",
      "footer",
      "blogPost",
      "custom",
    ]);
  });

  it("each have a list of variants and a valid example", () => {
    expect(Object.keys(sectionVariants).sort()).toEqual(
      [...sectionTypes].sort(),
    );
    expect(Object.keys(exampleSections).sort()).toEqual(
      [...sectionTypes].sort(),
    );
  });
});

describe.each(sectionTypes)("%s section", (type) => {
  it("parses a valid example inside a full spec, unchanged", () => {
    const spec = specWithSection(example(type));
    const result = siteSpecSchema.safeParse(spec);
    expect(result.error?.issues).toBeUndefined();
    expect(result.data).toEqual(spec);
  });

  it("parses on its own as a block", () => {
    expect(sectionSchema.safeParse(example(type)).success).toBe(true);
  });

  it.each(sectionVariants[type])("accepts the variant %s", (variant) => {
    const spec = withEdit(type, (s) => (s.variant = variant));
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("rejects a variant that is not in its list", () => {
    expectRejectedAt(
      withEdit(type, (s) => (s.variant = "does-not-exist")),
      `${SECTION}.variant`,
    );
  });

  it("rejects a variant that belongs to another type", () => {
    const other = (Object.keys(sectionVariants) as SectionType[]).find(
      (t) =>
        t !== type &&
        sectionVariants[t].some(
          (v) => !(sectionVariants[type] as readonly string[]).includes(v),
        ),
    )!;
    const foreign = (sectionVariants[other] as readonly string[]).find(
      (v) => !(sectionVariants[type] as readonly string[]).includes(v),
    )!;
    expectRejectedAt(
      withEdit(type, (s) => (s.variant = foreign)),
      `${SECTION}.variant`,
    );
  });

  it("rejects an unknown key in content", () => {
    const spec = withEdit(type, (s) => (content(s).extra = "x"));
    const issue = siteSpecSchema
      .safeParse(spec)
      .error?.issues.find((i) => i.code === "unrecognized_keys");
    expect(issue?.path.join(".")).toBe(`${SECTION}.content`);
  });

  it("rejects content that is not an object", () => {
    expectRejectedAt(
      withEdit(type, (s) => (s.content = "text")),
      `${SECTION}.content`,
    );
  });

  it("rejects another type's content", () => {
    const wrong = type === "hero" ? "about" : "hero";
    expectRejectedAt(
      withEdit(type, (s) => (s.content = example(wrong).content)),
      `${SECTION}.content`,
    );
  });

  it.each([
    ["id", undefined],
    ["media", undefined],
    ["visible", undefined],
    ["visible", "yes"],
  ])("keeps the envelope: rejects %s = %s", (key, value) => {
    const spec = withEdit(type, (s) => {
      if (value === undefined) delete s[key];
      else s[key] = value;
    });
    expectRejectedAt(spec, `${SECTION}.${key}`);
  });

  it("allows anchorId to be left out", () => {
    const spec = withEdit(type, (s) => delete s.anchorId);
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});

describe("unknown section types", () => {
  it.each([
    ["a made-up type", "carousel"],
    ["a type in the wrong case", "Hero"],
    ["a type with spaces", "Hero Banner"],
    ["an empty type", ""],
    ["a plural of a real type", "heroes"],
    ["a non-string type", 7],
  ])("rejects %s", (_name, type) => {
    const spec = withEdit("hero", (s) => (s.type = type));
    expectRejectedAt(spec, `${SECTION}.type`);
  });

  it("rejects a section with no type", () => {
    const spec = withEdit("hero", (s) => delete s.type);
    expect(siteSpecSchema.safeParse(spec).success).toBe(false);
  });

  it("rejects an unknown type on its own as a block", () => {
    const section = { ...example("hero"), type: "carousel" };
    expect(sectionSchema.safeParse(section).success).toBe(false);
  });

  it("does not accept the old open envelope (any camelCase type, any content)", () => {
    const section = {
      ...example("hero"),
      type: "heroBanner",
      content: { whatever: 1 },
    };
    expect(sectionSchema.safeParse(section).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Bad content, per type
// ---------------------------------------------------------------------------

type BadCase = [name: string, edit: (c: Json) => void, path: string];

/** Remove a required key and expect the error at that key. */
const missing = (...keys: string[]): BadCase[] =>
  keys.map((key) => [`a missing ${key}`, (c) => delete c[key], key]);

const badContent: Record<SectionType, BadCase[]> = {
  hero: [
    ...missing("heading"),
    ["an empty heading", (c) => (c.heading = ""), "heading"],
    ["a numeric heading", (c) => (c.heading = 5), "heading"],
    ["an empty subheading", (c) => (c.subheading = ""), "subheading"],
    [
      "a button without a label",
      (c) => delete at(c, "primaryButton").label,
      "primaryButton.label",
    ],
    [
      "a button with an unknown target kind",
      (c) => (at(c, "primaryButton").target = { kind: "email", to: "a@b.c" }),
      "primaryButton.target.kind",
    ],
    [
      "an external button with a non-http url",
      (c) =>
        (at(c, "secondaryButton").target = {
          kind: "external",
          url: "javascript:alert(1)",
        }),
      "secondaryButton.target.url",
    ],
    [
      "an anchor button with a bad anchor",
      (c) =>
        (at(c, "secondaryButton").target = { kind: "anchor", anchorId: "1st" }),
      "secondaryButton.target.anchorId",
    ],
    ["a visual that is not an id", (c) => (c.visual = "has spaces"), "visual"],
  ],
  about: [
    ...missing("heading", "body"),
    ["an empty body", (c) => (c.body = ""), "body"],
  ],
  services: [
    ...missing("heading", "items"),
    ["no items", (c) => (c.items = []), "items"],
    ["items that are not an array", (c) => (c.items = {}), "items"],
    [
      "an item without a title",
      (c) => delete at(c, "items", 0).title,
      "items.0.title",
    ],
    [
      "an item without a description",
      (c) => delete at(c, "items", 1).description,
      "items.1.description",
    ],
    [
      "an unknown key on an item",
      (c) => (at(c, "items", 0).price = "£5"),
      "items.0",
    ],
  ],
  features: [
    ...missing("heading", "items"),
    ["no items", (c) => (c.items = []), "items"],
    [
      "an item without a title",
      (c) => delete at(c, "items", 0).title,
      "items.0.title",
    ],
  ],
  pricing: [
    ...missing("heading", "plans"),
    ["no plans", (c) => (c.plans = []), "plans"],
    [
      "a plan without a name",
      (c) => delete at(c, "plans", 0).name,
      "plans.0.name",
    ],
    [
      "a plan without a price",
      (c) => delete at(c, "plans", 0).price,
      "plans.0.price",
    ],
    [
      "a numeric price (price is text as written)",
      (c) => (at(c, "plans", 0).price = 12),
      "plans.0.price",
    ],
    [
      "a plan without a features list",
      (c) => delete at(c, "plans", 1).features,
      "plans.1.features",
    ],
    [
      "an empty feature line",
      (c) => ((at(c, "plans", 0).features as string[])[0] = ""),
      "plans.0.features.0",
    ],
    [
      "highlighted that is not a boolean",
      (c) => (at(c, "plans", 0).highlighted = "yes"),
      "plans.0.highlighted",
    ],
  ],
  testimonials: [
    ...missing("items"),
    ["no items", (c) => (c.items = []), "items"],
    [
      "an item without a quote",
      (c) => delete at(c, "items", 0).quote,
      "items.0.quote",
    ],
    [
      "an item without an author",
      (c) => delete at(c, "items", 1).author,
      "items.1.author",
    ],
    ["an empty heading", (c) => (c.heading = ""), "heading"],
  ],
  team: [
    ...missing("heading", "members"),
    ["no members", (c) => (c.members = []), "members"],
    [
      "a member without a name",
      (c) => delete at(c, "members", 0).name,
      "members.0.name",
    ],
    [
      "a member without a role",
      (c) => delete at(c, "members", 1).role,
      "members.1.role",
    ],
  ],
  gallery: [
    ...missing("galleryId"),
    [
      "inline images instead of a gallery id",
      (c) => ((c.galleryId = "gal_bread"), (c.items = [])),
      "",
    ],
    ["a gallery id with spaces", (c) => (c.galleryId = "a b"), "galleryId"],
  ],
  faq: [
    ...missing("heading", "items"),
    ["no items", (c) => (c.items = []), "items"],
    [
      "an item without a question",
      (c) => delete at(c, "items", 0).question,
      "items.0.question",
    ],
    [
      "an item without an answer",
      (c) => delete at(c, "items", 1).answer,
      "items.1.answer",
    ],
  ],
  contact: [
    ...missing("heading"),
    ["an invalid email", (c) => (c.email = "not-an-email"), "email"],
    ["a phone with letters", (c) => (c.phone = "call me"), "phone"],
    ["a too short phone", (c) => (c.phone = "123"), "phone"],
    ["an empty address", (c) => (c.address = ""), "address"],
    [
      "opening hours without a time",
      (c) => delete at(c, "hours", 0).time,
      "hours.0.time",
    ],
    [
      "no way to get in touch",
      (c) => {
        delete c.formId;
        delete c.email;
        delete c.phone;
        delete c.address;
      },
      "",
    ],
  ],
  cta: [
    ...missing("heading", "primaryButton"),
    [
      "a primary button without a target",
      (c) => delete at(c, "primaryButton").target,
      "primaryButton.target",
    ],
  ],
  footer: [
    ...missing("copyright"),
    ["an empty copyright", (c) => (c.copyright = ""), "copyright"],
    [
      "links in the footer (they live in navigation.footer)",
      (c) => (c.links = []),
      "",
    ],
  ],
  blogPost: [
    ["an unknown content key", (c) => (c.postId = "p1"), ""],
    ["an empty heading", (c) => (c.heading = ""), "heading"],
    ["an empty introduction", (c) => (c.intro = ""), "intro"],
  ],
  custom: [
    ...missing("blocks"),
    [
      "a block of an unknown kind",
      (c) => (c.blocks = [{ kind: "video", video: "media_clip" }]),
      "blocks.0.kind",
    ],
    [
      "a heading block with an empty heading",
      (c) => (c.blocks = [{ kind: "heading", heading: "" }]),
      "blocks.0.heading",
    ],
    [
      "a text block with no body",
      (c) => (c.blocks = [{ kind: "text" }]),
      "blocks.0.body",
    ],
    [
      "an unknown key in a block",
      (c) => (c.blocks = [{ kind: "image", image: "media_hero", alt: "x" }]),
      "blocks.0",
    ],
    [
      "a button block with no target",
      (c) => (c.blocks = [{ kind: "button", label: "Go" }]),
      "blocks.0.target",
    ],
    [
      "columns with only one column",
      (c) =>
        (c.blocks = [
          {
            kind: "columns",
            columns: [{ blocks: [{ kind: "text", body: "A" }] }],
          },
        ]),
      "blocks.0.columns",
    ],
    [
      "columns with four columns",
      (c) =>
        (c.blocks = [
          {
            kind: "columns",
            columns: Array.from({ length: 4 }, () => ({
              blocks: [{ kind: "text", body: "A" }],
            })),
          },
        ]),
      "blocks.0.columns",
    ],
    [
      "an empty column",
      (c) =>
        (c.blocks = [
          {
            kind: "columns",
            columns: [
              { blocks: [] },
              { blocks: [{ kind: "text", body: "A" }] },
            ],
          },
        ]),
      "blocks.0.columns.0.blocks",
    ],
    [
      "columns inside columns",
      (c) =>
        (c.blocks = [
          {
            kind: "columns",
            columns: [
              {
                blocks: [
                  {
                    kind: "columns",
                    columns: [
                      { blocks: [{ kind: "text", body: "A" }] },
                      { blocks: [{ kind: "text", body: "B" }] },
                    ],
                  },
                ],
              },
              { blocks: [{ kind: "text", body: "C" }] },
            ],
          },
        ]),
      "blocks.0.columns.0.blocks.0.kind",
    ],
  ],
};

describe("each type rejects bad content", () => {
  describe.each(sectionTypes)("%s", (type) => {
    it.each(badContent[type])("rejects %s", (_name, edit, path) => {
      const spec = withEdit(type, (s) => edit(content(s)));
      const expected = path
        ? `${SECTION}.content.${path}`
        : `${SECTION}.content`;
      expectRejectedAt(spec, expected);
    });
  });

  it("has a bad case for every type", () => {
    for (const type of sectionTypes) {
      expect(badContent[type].length).toBeGreaterThan(0);
    }
  });
});

describe("contact", () => {
  it.each([
    ["a form", { formId: "form_contact" }],
    ["an email", { email: "a@b.example" }],
    ["a phone", { phone: "01234 567890" }],
    ["an address", { address: "1 High Street" }],
  ])("is enough with only %s", (_name, way) => {
    const spec = withEdit("contact", (s) => {
      s.content = { heading: "Hello", ...way };
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});

describe("minimal content", () => {
  it("accepts only the required keys of each type", () => {
    const minimal: Record<SectionType, Json> = {
      hero: { heading: "Hi" },
      about: { heading: "About", body: "Text" },
      services: { heading: "S", items: [{ title: "T", description: "D" }] },
      features: { heading: "F", items: [{ title: "T", description: "D" }] },
      pricing: {
        heading: "P",
        plans: [{ name: "N", price: "£1", features: [] }],
      },
      testimonials: { items: [{ quote: "Q", author: "A" }] },
      team: { heading: "T", members: [{ name: "N", role: "R" }] },
      gallery: { galleryId: "gal_bread" },
      faq: { heading: "F", items: [{ question: "Q", answer: "A" }] },
      contact: { heading: "C", email: "a@b.example" },
      cta: {
        heading: "Go",
        primaryButton: {
          label: "Go",
          target: { kind: "external", url: "https://example.com" },
        },
      },
      footer: { copyright: "© Acme" },
      blogPost: {},
      custom: { blocks: [] },
    };
    for (const type of sectionTypes) {
      const spec = withEdit(type, (s) => {
        s.content = minimal[type];
        s.media = [];
        delete s.anchorId;
      });
      const result = siteSpecSchema.safeParse(spec);
      expect(result.error?.issues, type).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// References out of content
// ---------------------------------------------------------------------------

describe("references in section content", () => {
  it("rejects a media id that is not in the media library", () => {
    const spec = withEdit("hero", (s) => {
      content(s).visual = "nope";
      s.media = ["media_hero", "nope"];
    });
    expectRejectedAt(spec, `${SECTION}.content.visual`);
  });

  it("rejects a media id that is in the library but not listed in section.media", () => {
    const spec = withEdit("hero", (s) => (s.media = []));
    expectRejectedAt(spec, `${SECTION}.content.visual`);
    const message = siteSpecSchema
      .safeParse(spec)
      .error?.issues.find(
        (i) => i.path.join(".") === `${SECTION}.content.visual`,
      )?.message;
    expect(message).toMatch(/missing from the section's media list/);
  });

  it("still rejects an unknown id in section.media itself", () => {
    const spec = withEdit("hero", (s) => (s.media = ["media_hero", "nope"]));
    expectRejectedAt(spec, `${SECTION}.media.1`);
  });

  it("allows section.media to list more than the content uses", () => {
    const spec = withEdit("about", (s) => delete content(s).visual);
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it.each([
    ["services", "items.0.image"],
    ["features", "items.0.image"],
    ["testimonials", "items.0.avatar"],
    ["team", "members.0.photo"],
    ["footer", "logo"],
    ["cta", "visual"],
    ["about", "visual"],
    ["testimonials", "items.0.video"],
    ["custom", "blocks.2.image"],
    ["custom", "blocks.4.columns.1.blocks.0.image"],
  ] as const)("checks media in %s at content.%s", (type, path) => {
    const spec = withEdit(type, (s) => {
      const keys = path.split(".");
      const last = keys.pop()!;
      const parent = at(
        content(s),
        ...keys.map((k) => (/^\d+$/.test(k) ? Number(k) : k)),
      );
      parent[last] = "nope";
      s.media = ["media_hero", "nope"];
    });
    expectRejectedAt(spec, `${SECTION}.content.${path}`);
  });

  it.each([
    ["hero", "primaryButton"],
    ["hero", "secondaryButton"],
    ["cta", "primaryButton"],
    ["cta", "secondaryButton"],
  ] as const)("rejects a %s %s that points at an unknown page", (type, key) => {
    const spec = withEdit(type, (s) => {
      at(content(s), key).target = { kind: "page", pageId: "page_nope" };
    });
    expectRejectedAt(spec, `${SECTION}.content.${key}.target.pageId`);
  });

  it.each([
    ["services", "items.0.button.target.pageId"],
    ["pricing", "plans.0.button.target.pageId"],
  ] as const)(
    "rejects a %s button that points at an unknown page",
    (type, path) => {
      const spec = withEdit(type, (s) => {
        const c = content(s);
        const list = (type === "services" ? c.items : c.plans) as Json[];
        list[0]!.button = {
          label: "Go",
          target: { kind: "page", pageId: "page_nope" },
        };
      });
      expectRejectedAt(spec, `${SECTION}.content.${path}`);
    },
  );

  it("rejects a contact form id that does not exist", () => {
    const spec = withEdit("contact", (s) => (content(s).formId = "form_nope"));
    expectRejectedAt(spec, `${SECTION}.content.formId`);
  });

  it("rejects a gallery id that does not exist", () => {
    const spec = withEdit(
      "gallery",
      (s) => (content(s).galleryId = "gal_nope"),
    );
    expectRejectedAt(spec, `${SECTION}.content.galleryId`);
  });

  it("checks sections on every page", () => {
    const spec = brokenSpec((s) => {
      const second = {
        id: "page_menu",
        slug: "menu",
        title: "Menu",
        sections: [{ ...example("gallery"), id: "sec_gallery_2" }],
      };
      at(second.sections[0]!, "content").galleryId = "gal_nope";
      (at(s) as { pages: unknown[] }).pages.push(second);
    });
    expectRejectedAt(spec, "pages.1.sections.0.content.galleryId");
  });

  it("accepts every reference in the examples (they all resolve)", () => {
    for (const type of sectionTypes) {
      expect(
        siteSpecSchema.safeParse(specWithSection(example(type))).success,
        type,
      ).toBe(true);
    }
  });
});

describe("sectionRefs", () => {
  const parse = (type: SectionType) =>
    sectionSchema.parse(example(type)) as Section;

  it("lists what a section's content points at, with paths relative to the section", () => {
    expect(sectionRefs(parse("hero"))).toEqual([
      {
        kind: "media",
        id: "media_hero",
        accepts: "any",
        path: ["content", "visual"],
      },
      {
        kind: "page",
        id: "page_home",
        path: ["content", "primaryButton", "target", "pageId"],
      },
    ]);
    expect(sectionRefs(parse("gallery"))).toEqual([
      { kind: "gallery", id: "gal_bread", path: ["content", "galleryId"] },
    ]);
    expect(sectionRefs(parse("contact"))).toEqual([
      { kind: "form", id: "form_contact", path: ["content", "formId"] },
    ]);
  });

  it("is empty for sections that point at nothing", () => {
    expect(sectionRefs(parse("faq"))).toEqual([]);
    expect(sectionRefs(parse("blogPost"))).toEqual([]);
  });

  it("follows a custom section's blocks, inside columns too", () => {
    expect(sectionRefs(parse("custom"))).toEqual([
      {
        kind: "media",
        id: "media_hero",
        accepts: "image",
        path: ["content", "blocks", 2, "image"],
      },
      {
        kind: "page",
        id: "page_home",
        path: ["content", "blocks", 3, "target", "pageId"],
      },
      {
        kind: "media",
        id: "media_hero",
        accepts: "image",
        path: ["content", "blocks", 4, "columns", 1, "blocks", 0, "image"],
      },
      {
        kind: "page",
        id: "page_home",
        path: [
          "content",
          "blocks",
          4,
          "columns",
          1,
          "blocks",
          1,
          "target",
          "pageId",
        ],
      },
    ]);
    expect(
      sectionRefs(
        sectionSchema.parse({
          ...example("custom"),
          content: { blocks: [] },
          media: [],
        }) as Section,
      ),
    ).toEqual([]);
  });
});
