import { z } from "zod";

/**
 * The site spec (brief section 5): the single source of truth for one site.
 *
 * Unknown keys: every object is STRICT. A key the schema does not know is a
 * validation error, never silently dropped. Reason: the spec is saved as
 * versioned snapshots, so stripping a key on write would lose data without
 * anyone noticing, and a typo in a field name (`desciption`) would pass as
 * valid. When the shape changes, `migrateSpec` (P1.3) moves old specs to the
 * new shape instead of relying on lenient parsing.
 *
 * No defaults: every key is required unless marked `.optional()`, so what is
 * parsed is exactly what is stored (input type equals output type).
 *
 * Placeholders that later tasks replace are marked `PLACEHOLDER(Px.y)`.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Identifier used across the spec (sites, pages, sections, media, forms...). */
const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[A-Za-z0-9_-]+$/,
    "Use letters, numbers, hyphen and underscore only",
  );

/** One URL path segment: lowercase words joined by hyphens. */
const SEGMENT = "[a-z0-9]+(?:-[a-z0-9]+)*";

/** A single slug, e.g. a blog post slug. */
const slugSchema = z
  .string()
  .regex(
    new RegExp(`^${SEGMENT}$`),
    "Use lowercase letters, numbers and hyphens",
  );

/**
 * A page path without leading or trailing slash, e.g. `about` or
 * `services/web-design`. The empty string is the home page.
 */
const pageSlugSchema = z
  .string()
  .regex(
    new RegExp(`^(?:${SEGMENT}(?:/${SEGMENT})*)?$`),
    "Use lowercase path segments separated by /, no leading or trailing slash",
  );

/** An http(s) URL. */
const httpUrlSchema = z.url({ protocol: /^https?$/ });

/** An absolute http(s) URL, or a root-relative path such as `/media/a.jpg`. */
const urlOrPathSchema = z.union([
  httpUrlSchema,
  z
    .string()
    .regex(/^\/(?!\/)\S*$/, "Use an http(s) URL or a path starting with /"),
]);

/** A root-relative path for redirects, e.g. `/old-page`. */
const sitePathSchema = z
  .string()
  .regex(/^\/(?!\/)\S*$/, "Use a path starting with /");

const isoDateTimeSchema = z.iso.datetime();

/** A reference to an entry in `mediaLibrary`. Checked in `siteSpecSchema`. */
const mediaIdSchema = idSchema;

const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour such as #1a73e8");

/** Free-form JSON object. Used where a later task defines the real shape. */
const jsonObjectSchema = z.record(z.string(), z.json());

// ---------------------------------------------------------------------------
// meta
// ---------------------------------------------------------------------------

export const siteStatusSchema = z.enum(["draft", "in_review", "published"]);

const seoDefaultsSchema = z.strictObject({
  /** e.g. `%s | Acme Bakery` */
  titleTemplate: z.string().min(1),
  description: z.string(),
  ogImage: mediaIdSchema.optional(),
});

const metaSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  /** BCP 47 language tag, e.g. `en` or `en-GB`. */
  language: z
    .string()
    .regex(
      /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/,
      "Use a language tag such as en or en-GB",
    ),
  status: siteStatusSchema,
  /** Custom domain (hostname only), when one is connected. */
  domain: z
    .string()
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i,
      "Use a hostname such as example.com",
    )
    .optional(),
  favicon: mediaIdSchema.optional(),
  seo: seoDefaultsSchema,
  /** Spec revision counter. Not the schema version (P1.3 adds `schemaVersion`). */
  version: z.number().int().min(1),
  updatedAt: isoDateTimeSchema,
  /** User id of the last editor. */
  updatedBy: z.string().min(1),
});

// ---------------------------------------------------------------------------
// source
// ---------------------------------------------------------------------------

const sourceSchema = z.discriminatedUnion("origin", [
  z.strictObject({
    origin: z.literal("url"),
    sourceUrl: httpUrlSchema,
  }),
  z.strictObject({
    origin: z.literal("questionnaire"),
    /** PLACEHOLDER(P3.2): typed questionnaire answers. */
    questionnaireAnswers: jsonObjectSchema,
  }),
]);

// ---------------------------------------------------------------------------
// design
// ---------------------------------------------------------------------------

const fontSchema = z.strictObject({
  family: z.string().min(1),
  source: z.enum(["google", "upload"]),
});

/**
 * Design tokens. Values live here, in the spec, and components read them
 * through CSS custom properties. Colours are hex values; radius, shadows and
 * button style are names of steps on a scale, never raw CSS.
 * PLACEHOLDER(P2.1): token defaults, the full scales and the palette rules.
 */
const tokensSchema = z.strictObject({
  colors: z.strictObject({
    primary: hexColorSchema,
    secondary: hexColorSchema,
    background: hexColorSchema,
    text: hexColorSchema,
    states: z.strictObject({
      success: hexColorSchema,
      warning: hexColorSchema,
      error: hexColorSchema,
      info: hexColorSchema,
    }),
  }),
  fonts: z.strictObject({
    heading: fontSchema,
    body: fontSchema,
  }),
  typeScale: z.strictObject({
    /** Body size in px. Never below 16 (brief section 6). */
    baseSize: z.number().min(16).max(24),
    /** Modular scale ratio, e.g. 1.25 (major third). */
    ratio: z.number().min(1.067).max(2),
    /** Use `clamp()` fluid sizing. */
    fluid: z.boolean(),
  }),
  spacing: z.strictObject({
    /** Step sizes in px, strictly increasing, e.g. 4, 8, 16, 24, 32, 48, 64, 96. */
    scale: z
      .array(z.number().int().min(1))
      .min(1)
      .refine(
        (steps) => steps.every((step, i) => i === 0 || step > steps[i - 1]!),
        {
          message: "Spacing steps must be strictly increasing",
        },
      ),
  }),
  radius: z.enum(["none", "sm", "md", "lg", "full"]),
  shadows: z.enum(["none", "sm", "md", "lg"]),
  buttonStyle: z.enum(["solid", "outline", "soft"]),
});

const designSchema = z.strictObject({
  /** A template id, or `custom`. */
  template: z.string().min(1),
  /** PLACEHOLDER(P10.3): parsed DESIGN.md guidelines. */
  designMd: jsonObjectSchema.optional(),
  tokens: tokensSchema,
});

// ---------------------------------------------------------------------------
// pages and sections
// ---------------------------------------------------------------------------

/**
 * PLACEHOLDER(P1.2): replace this envelope with the discriminated union of the
 * 12 core section types plus `blogPost` and `custom`. Until then `type` is any
 * lower camel-case word and `content` is any JSON object.
 */
const sectionSchema = z.strictObject({
  id: idSchema,
  type: z
    .string()
    .regex(/^[a-z][A-Za-z0-9]*$/, "Use a camelCase section type name"),
  variant: z.string().min(1),
  content: jsonObjectSchema,
  /** References to `mediaLibrary` entries used by this section. */
  media: z.array(mediaIdSchema),
  visible: z.boolean(),
  /** HTML id for in-page links, e.g. `pricing`. */
  anchorId: z
    .string()
    .regex(
      /^[A-Za-z][A-Za-z0-9_-]*$/,
      "Start with a letter; letters, numbers, hyphen, underscore",
    )
    .optional(),
});

const pageSeoSchema = z.strictObject({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  ogImage: mediaIdSchema.optional(),
  noIndex: z.boolean().optional(),
});

const pageSchema = z.strictObject({
  id: idSchema,
  slug: pageSlugSchema,
  title: z.string().min(1),
  seo: pageSeoSchema.optional(),
  /** Ordered. */
  sections: z.array(sectionSchema),
});

// ---------------------------------------------------------------------------
// mediaLibrary and galleries
// ---------------------------------------------------------------------------

const mediaItemSchema = z.strictObject({
  id: idSchema,
  url: urlOrPathSchema,
  /** Required (P4.4). */
  alt: z.string().min(1),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  /** Credit or licence note, e.g. "Photo by A. Smith, CC BY 4.0". */
  licenceNote: z.string().min(1).optional(),
});

const galleryItemSchema = z.strictObject({
  mediaId: mediaIdSchema,
  caption: z.string().optional(),
});

const gallerySchema = z.strictObject({
  id: idSchema,
  items: z.array(galleryItemSchema),
});

// ---------------------------------------------------------------------------
// blog
// ---------------------------------------------------------------------------

const blogPostSchema = z.strictObject({
  id: idSchema,
  slug: slugSchema,
  title: z.string().min(1),
  /** Publication date, `YYYY-MM-DD`. */
  date: z.iso.date(),
  author: z.string().min(1),
  tags: z.array(z.string().min(1)),
  excerpt: z.string(),
  cover: mediaIdSchema.optional(),
  /** Markdown. */
  body: z.string(),
  status: z.enum(["draft", "published"]),
});

const blogSchema = z.strictObject({
  posts: z.array(blogPostSchema),
  settings: z.strictObject({
    postsPerPage: z.number().int().min(1).max(100),
    categories: z.array(z.string().min(1)),
  }),
});

// ---------------------------------------------------------------------------
// navigation
// ---------------------------------------------------------------------------

const navLinkSchema = z.strictObject({
  label: z.string().min(1),
  target: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("page"), pageId: idSchema }),
    z.strictObject({ kind: z.literal("external"), url: httpUrlSchema }),
  ]),
});

const navigationSchema = z.strictObject({
  header: z.array(navLinkSchema),
  footer: z.array(navLinkSchema),
});

// ---------------------------------------------------------------------------
// forms
// ---------------------------------------------------------------------------

const formFieldSchema = z.strictObject({
  id: idSchema,
  type: z.enum(["text", "email", "tel", "textarea", "select", "checkbox"]),
  label: z.string().min(1),
  required: z.boolean(),
  /** Choices for `select`. */
  options: z.array(z.string().min(1)).optional(),
});

const formSchema = z.strictObject({
  id: idSchema,
  fields: z.array(formFieldSchema).min(1),
  /**
   * Third-party form endpoint (Formspree, Basin, Web3Forms...).
   * PLACEHOLDER(P1.4): any http(s) URL is accepted here. P1.4 rejects
   * first-party endpoints.
   */
  endpoint: httpUrlSchema,
  successMessage: z.string().min(1),
});

// ---------------------------------------------------------------------------
// redirects
// ---------------------------------------------------------------------------

const redirectSchema = z.strictObject({
  /** Old path on the previous site. */
  from: sitePathSchema,
  /** New path, or a full URL for a domain move. */
  to: z.union([sitePathSchema, httpUrlSchema]),
});

// ---------------------------------------------------------------------------
// The site spec
// ---------------------------------------------------------------------------

/** Items of `ids` that appear more than once. */
function duplicates(ids: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  }
  return dupes;
}

export const siteSpecSchema = z
  .strictObject({
    meta: metaSchema,
    source: sourceSchema,
    design: designSchema,
    /** At least one page. */
    pages: z.array(pageSchema).min(1),
    mediaLibrary: z.array(mediaItemSchema),
    galleries: z.array(gallerySchema),
    blog: blogSchema,
    navigation: navigationSchema,
    forms: z.array(formSchema),
    redirects: z.array(redirectSchema),
  })
  .superRefine((spec, ctx) => {
    const fail = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    // Unique ids and slugs.
    const unique = (
      label: string,
      values: readonly string[],
      itemPath: (index: number) => (string | number)[],
    ) => {
      const dupes = duplicates(values);
      values.forEach((value, i) => {
        if (dupes.has(value))
          fail(itemPath(i), `Duplicate ${label} "${value}"`);
      });
    };

    unique(
      "page id",
      spec.pages.map((p) => p.id),
      (i) => ["pages", i, "id"],
    );
    unique(
      "page slug",
      spec.pages.map((p) => p.slug),
      (i) => ["pages", i, "slug"],
    );
    unique(
      "media id",
      spec.mediaLibrary.map((m) => m.id),
      (i) => ["mediaLibrary", i, "id"],
    );
    unique(
      "gallery id",
      spec.galleries.map((g) => g.id),
      (i) => ["galleries", i, "id"],
    );
    unique(
      "form id",
      spec.forms.map((f) => f.id),
      (i) => ["forms", i, "id"],
    );
    unique(
      "blog post id",
      spec.blog.posts.map((p) => p.id),
      (i) => ["blog", "posts", i, "id"],
    );
    unique(
      "blog post slug",
      spec.blog.posts.map((p) => p.slug),
      (i) => ["blog", "posts", i, "slug"],
    );
    unique(
      "redirect source",
      spec.redirects.map((r) => r.from),
      (i) => ["redirects", i, "from"],
    );

    // Section ids are unique across the whole site (diffing and comments rely on it).
    const sectionIds: string[] = [];
    const sectionPaths: (string | number)[][] = [];
    spec.pages.forEach((page, p) =>
      page.sections.forEach((section, s) => {
        sectionIds.push(section.id);
        sectionPaths.push(["pages", p, "sections", s, "id"]);
      }),
    );
    unique("section id", sectionIds, (i) => sectionPaths[i]!);

    // Redirects that point at themselves loop forever.
    spec.redirects.forEach((r, i) => {
      if (r.from === r.to)
        fail(["redirects", i, "to"], "A redirect cannot point to itself");
    });

    // References must resolve.
    const mediaIds = new Set(spec.mediaLibrary.map((m) => m.id));
    const checkMedia = (id: string | undefined, path: (string | number)[]) => {
      if (id !== undefined && !mediaIds.has(id)) {
        fail(path, `Unknown media id "${id}"`);
      }
    };

    checkMedia(spec.meta.favicon, ["meta", "favicon"]);
    checkMedia(spec.meta.seo.ogImage, ["meta", "seo", "ogImage"]);
    spec.pages.forEach((page, p) => {
      checkMedia(page.seo?.ogImage, ["pages", p, "seo", "ogImage"]);
      page.sections.forEach((section, s) =>
        section.media.forEach((id, m) =>
          checkMedia(id, ["pages", p, "sections", s, "media", m]),
        ),
      );
    });
    spec.galleries.forEach((gallery, g) =>
      gallery.items.forEach((item, i) =>
        checkMedia(item.mediaId, ["galleries", g, "items", i, "mediaId"]),
      ),
    );
    spec.blog.posts.forEach((post, i) =>
      checkMedia(post.cover, ["blog", "posts", i, "cover"]),
    );

    const pageIds = new Set(spec.pages.map((p) => p.id));
    (["header", "footer"] as const).forEach((area) =>
      spec.navigation[area].forEach((link, i) => {
        if (link.target.kind === "page" && !pageIds.has(link.target.pageId)) {
          fail(
            ["navigation", area, i, "target", "pageId"],
            `Unknown page id "${link.target.pageId}"`,
          );
        }
      }),
    );

    // A select field needs choices.
    spec.forms.forEach((form, f) =>
      form.fields.forEach((field, i) => {
        if (field.type === "select" && (field.options?.length ?? 0) === 0) {
          fail(
            ["forms", f, "fields", i, "options"],
            "A select field needs at least one option",
          );
        }
      }),
    );
  });

/** The site spec as stored and passed around. Inferred from the schema. */
export type SiteSpec = z.infer<typeof siteSpecSchema>;

export type SiteStatus = z.infer<typeof siteStatusSchema>;
export type SiteMeta = z.infer<typeof metaSchema>;
export type SiteSource = z.infer<typeof sourceSchema>;
export type SiteDesign = z.infer<typeof designSchema>;
export type DesignTokens = z.infer<typeof tokensSchema>;
export type Page = z.infer<typeof pageSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type MediaItem = z.infer<typeof mediaItemSchema>;
export type Gallery = z.infer<typeof gallerySchema>;
export type Blog = z.infer<typeof blogSchema>;
export type BlogPost = z.infer<typeof blogPostSchema>;
export type Navigation = z.infer<typeof navigationSchema>;
export type NavLink = z.infer<typeof navLinkSchema>;
export type Form = z.infer<typeof formSchema>;
export type FormField = z.infer<typeof formFieldSchema>;
export type Redirect = z.infer<typeof redirectSchema>;

/** The block schemas, exported so a boundary can validate one block alone. */
export const specBlocks = {
  meta: metaSchema,
  source: sourceSchema,
  design: designSchema,
  tokens: tokensSchema,
  page: pageSchema,
  section: sectionSchema,
  mediaItem: mediaItemSchema,
  gallery: gallerySchema,
  blog: blogSchema,
  navigation: navigationSchema,
  form: formSchema,
  redirect: redirectSchema,
} as const;
