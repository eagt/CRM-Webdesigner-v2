import { z } from "zod";
import {
  externalTargetSchema,
  hexColorSchema,
  httpUrlSchema,
  idSchema,
  isoDateTimeSchema,
  languageTagSchema,
  mediaIdSchema,
  pageSlugSchema,
  pageTargetSchema,
  sitePathSchema,
  slugSchema,
} from "./primitives";
import {
  blogPage,
  categoryLists,
  categoryPageSlug,
  listPageCount,
  listPageSlug,
  postPageSlug,
  publishedPosts,
} from "./blog";
import { storedDesignMdSchema } from "./design-md";
import { endpointProblem, ownDomainProblem } from "./endpoint";
import { mediaItemSchema, type MediaAccepts } from "./media";
import { headerStyleSchema, sectionRefs, sectionSchema } from "./sections";
import {
  buttonLinkSchema,
  storedQuestionnaireAnswersSchema,
} from "./questionnaire";
import { tokensSchema } from "./tokens";
import { CURRENT_SCHEMA_VERSION } from "./version";

/**
 * The site spec (brief section 5): the single source of truth for one site.
 *
 * Unknown keys: every object is STRICT. A key the schema does not know is a
 * validation error, never silently dropped. Reason: the spec is saved as
 * versioned snapshots, so stripping a key on write would lose data without
 * anyone noticing, and a typo in a field name (`desciption`) would pass as
 * valid. When the shape changes, `migrateSpec` moves old specs to the
 * new shape instead of relying on lenient parsing.
 *
 * No defaults: every key is required unless marked `.optional()`, so what is
 * parsed is exactly what is stored (input type equals output type).
 *
 * Placeholders that later tasks replace are marked `PLACEHOLDER(Px.y)`.
 */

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

/** The sizes of the header logo (its height): `md` is the default. */
export const LOGO_SIZES = ["sm", "md", "lg"] as const;
export type LogoSize = (typeof LOGO_SIZES)[number];

/**
 * How the header logo looks (P3.19): a colour behind the picture and a size,
 * each a choice (a hex colour, a step), never raw CSS. Absent means as it is.
 */
export const logoStyleSchema = z
  .strictObject({
    backgroundColor: hexColorSchema.optional(),
    size: z.enum(LOGO_SIZES).optional(),
  })
  .refine(
    (style) => Object.keys(style).length > 0,
    "A logo style has at least one part; leave it out for none",
  );
export type LogoStyle = z.infer<typeof logoStyleSchema>;

const metaSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  /** BCP 47 language tag, e.g. `en` or `en-GB`. */
  language: languageTagSchema,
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
  /** The logo shown in the header: an image of the media library (P3.14). */
  logo: mediaIdSchema.optional(),
  /** The look of the header logo (P3.19). Optional: no `schemaVersion` bump. */
  logoStyle: logoStyleSchema.optional(),
  /**
   * A second logo for the dark theme (P3.21): an image of the media library,
   * shown in the header instead of `logo` while the site is dark. Used only on
   * a site with a dark theme (`design.tokens.darkColors`). Optional, additive:
   * no `schemaVersion` bump.
   */
  darkLogo: mediaIdSchema.optional(),
  seo: seoDefaultsSchema,
  /**
   * `single`: the published site is one page, every page of the spec a group
   * on it, and the top menu shows one group at a time. `pages` (also when
   * absent): one address for each page.
   */
  layout: z.enum(["single", "pages"]).optional(),
  /** The header stays at the top of the window while the page scrolls. Absent: it does not. */
  stickyHeader: z.boolean().optional(),
  /** Spec revision counter. Not the schema version (that is top-level `schemaVersion`). */
  version: z.number().int().min(1),
  updatedAt: isoDateTimeSchema,
  /** User id of the last editor. */
  updatedBy: z.string().min(1),
});

// ---------------------------------------------------------------------------
// source
// ---------------------------------------------------------------------------

const writtenSchema = z.strictObject({
  contact: z
    .strictObject({
      email: z.string().max(500).optional(),
      phone: z.string().max(500).optional(),
      address: z.string().max(1000).optional(),
      hours: z
        .array(
          z.strictObject({
            days: z.string().max(500),
            time: z.string().max(500),
          }),
        )
        .max(50)
        .optional(),
    })
    .optional(),
  social: z
    .array(
      z.strictObject({
        slot: z.enum(["facebook", "instagram", "other"]),
        label: z.string().min(1).max(200),
        url: buttonLinkSchema,
      }),
    )
    .max(3)
    .optional(),
  buttonLinks: z.array(buttonLinkSchema).max(8).optional(),
  /**
   * The customer reviews code put in the reviews section (P3.25a), word for
   * word, so a review the answers made can be told from one the team changed.
   * Absent: none were put in.
   */
  reviews: z
    .array(
      z.strictObject({
        quote: z.string().min(1).max(1000),
        name: z.string().min(1).max(200),
        role: z.string().min(1).max(200).optional(),
      }),
    )
    .max(20)
    .optional(),
  /**
   * The photos code put in the home page gallery (P3.25c): the picture's
   * address, size and the description the person wrote, so a gallery the
   * answers made can be told from one the team changed. Absent: none were put in.
   */
  photos: z
    .array(
      z.strictObject({
        url: httpUrlSchema.max(2000),
        width: z.number().int().min(1).max(10000),
        height: z.number().int().min(1).max(10000),
        alt: z.string().min(1).max(500),
      }),
    )
    .max(20)
    .optional(),
});
export type WrittenRecord = z.infer<typeof writtenSchema>;

const sourceSchema = z.discriminatedUnion("origin", [
  z.strictObject({
    origin: z.literal("url"),
    sourceUrl: httpUrlSchema,
  }),
  z.strictObject({
    origin: z.literal("questionnaire"),
    /**
     * The answers the site was made from, kept for re-generation (P3.2). A
     * JSON object; one with `answersVersion` must be valid answers. See
     * `storedQuestionnaireAnswersSchema`.
     */
    questionnaireAnswers: storedQuestionnaireAnswersSchema,
    /**
     * The booking or shop link the hero and call-to-action buttons were last
     * WRITTEN from (P3.24). A whole-site rewrite uses it to tell a button the
     * answers made (follows the link) from one the team set by hand (kept).
     * Absent: they were written without a link. Optional and additive, so no
     * `schemaVersion` bump.
     */
    buttonLink: z.url({ protocol: /^https$/ }).optional(),
    /**
     * What code last PUT in the site from the answers, so that a change in the
     * answers can reach one part of the site without a whole-site rewrite, and
     * a value the team changed by hand is told apart and kept. Contact details
     * (contact section), social links (footer menu) and every button link that
     * may still be on a hero or call-to-action button. Written by every
     * whole-site rewrite and every focused update; never read by the renderer.
     * Optional and additive, so no `schemaVersion` bump.
     */
    written: writtenSchema.optional(),
  }),
]);

// ---------------------------------------------------------------------------
// design
// ---------------------------------------------------------------------------

const designSchema = z.strictObject({
  /** A template id, or `custom`. */
  template: z.string().min(1),
  /** Parsed DESIGN.md, or an unchanged legacy JSON object. */
  designMd: storedDesignMdSchema.optional(),
  tokens: tokensSchema,
  /** The navbar's own look (X.14). Optional, additive: no `schemaVersion` bump. */
  navbar: headerStyleSchema.optional(),
});

// ---------------------------------------------------------------------------
// pages and sections
// ---------------------------------------------------------------------------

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
  /**
   * One of `blog.settings.categories` (P8.4a). Optional, so a post stored
   * before has none; no category is the missing key.
   */
  category: z.string().min(1).optional(),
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
    pageTargetSchema,
    externalTargetSchema,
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

/**
 * Third-party form endpoint (Formspree, Basin, Web3Forms...), so a form never
 * depends on our servers (core principle 2). https only, no credentials, a
 * host name (no IP address, nothing local), and not one of our hosts: see
 * `endpoint.ts`. A rule that needs the whole spec (the site's own
 * `meta.domain`) is in `siteSpecSchema`.
 */
const formEndpointSchema = httpUrlSchema.superRefine((endpoint, ctx) => {
  const problem = endpointProblem(endpoint);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

/**
 * The name of a field a form sends (P9.11): a letter or underscore first, then
 * letters, digits, `_` and `-`, at most 64. Covers `access_key`, `_gotcha`,
 * `botcheck`, `redirect`; keeps out anything that is not a plain form name.
 */
const formParamNameSchema = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/,
    "Use letters, digits, _ and - only, starting with a letter or _ (at most 64 characters)",
  );

const formSchema = z.strictObject({
  id: idSchema,
  fields: z.array(formFieldSchema).min(1),
  endpoint: formEndpointSchema,
  successMessage: z.string().min(1),
  /**
   * Provider-specific hidden fields (P9.11), sent with every answer:
   * Web3Forms' `access_key`, a `subject`, a `redirect`. Public by nature (they
   * are in the page's HTML), so never a secret. Optional: no `schemaVersion`
   * bump.
   */
  hiddenFields: z
    .record(formParamNameSchema, z.string().max(500))
    .refine((fields) => Object.keys(fields).length <= 10, {
      message: "At most 10 hidden fields",
    })
    .optional(),
  /**
   * Name of an empty trap field (Formspree's `_gotcha`) that people never see
   * and bots fill in (P9.11). Optional: no `schemaVersion` bump.
   */
  honeypot: formParamNameSchema.optional(),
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
    /**
     * Version of the spec SHAPE, so saved specs can be moved forward by
     * `migrateSpec`. It sits at the top, outside `meta`, because it must be
     * readable before anything else in an old spec is trusted. This schema
     * only accepts the current version: an older spec goes through
     * `migrateSpec` first. (Not `meta.version`, the revision counter.)
     */
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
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
    const mediaById = new Map(spec.mediaLibrary.map((m) => [m.id, m]));
    /** The id must exist, and be of a kind the slot accepts (default: an image). */
    const checkMedia = (
      id: string | undefined,
      path: (string | number)[],
      accepts: MediaAccepts = "image",
    ): boolean => {
      if (id === undefined) return true;
      const item = mediaById.get(id);
      if (!item) {
        fail(path, `Unknown media id "${id}"`);
        return false;
      }
      if (accepts !== "any" && item.kind !== accepts) {
        const a = (kind: string) => (kind === "image" ? "an image" : "a video");
        fail(
          path,
          `Media "${id}" is ${a(item.kind)}, but ${a(accepts)} is needed here`,
        );
        return false;
      }
      return true;
    };

    // A video's poster is an image of the library.
    spec.mediaLibrary.forEach((item, i) => {
      if (item.kind === "video")
        checkMedia(item.poster, ["mediaLibrary", i, "poster"]);
    });

    checkMedia(spec.meta.favicon, ["meta", "favicon"]);
    checkMedia(spec.meta.logo, ["meta", "logo"]);
    checkMedia(spec.meta.darkLogo, ["meta", "darkLogo"]);
    checkMedia(spec.meta.seo.ogImage, ["meta", "seo", "ogImage"]);
    const pageIds = new Set(spec.pages.map((p) => p.id));
    const formIds = new Set(spec.forms.map((f) => f.id));
    const galleryIds = new Set(spec.galleries.map((g) => g.id));
    spec.pages.forEach((page, p) => {
      checkMedia(page.seo?.ogImage, ["pages", p, "seo", "ogImage"]);
      page.sections.forEach((section, s) => {
        const at = ["pages", p, "sections", s];
        section.media.forEach((id, m) =>
          checkMedia(id, [...at, "media", m], "any"),
        );

        // What the content points at must exist.
        for (const ref of sectionRefs(section)) {
          const path = [...at, ...ref.path];
          if (ref.kind === "media") {
            if (
              checkMedia(ref.id, path, ref.accepts) &&
              !section.media.includes(ref.id)
            ) {
              fail(
                path,
                `Media id "${ref.id}" is used here but missing from the section's media list`,
              );
            }
          } else if (ref.kind === "page" && !pageIds.has(ref.id)) {
            fail(path, `Unknown page id "${ref.id}"`);
          } else if (ref.kind === "form" && !formIds.has(ref.id)) {
            fail(path, `Unknown form id "${ref.id}"`);
          } else if (ref.kind === "gallery" && !galleryIds.has(ref.id)) {
            fail(path, `Unknown gallery id "${ref.id}"`);
          }
        }
      });
    });
    spec.galleries.forEach((gallery, g) =>
      gallery.items.forEach((item, i) =>
        checkMedia(
          item.mediaId,
          ["galleries", g, "items", i, "mediaId"],
          "any",
        ),
      ),
    );
    spec.blog.posts.forEach((post, i) =>
      checkMedia(post.cover, ["blog", "posts", i, "cover"]),
    );

    // A post's category is one of the blog's (P8.4a).
    const categories = new Set(spec.blog.settings.categories);
    spec.blog.posts.forEach((post, i) => {
      if (post.category !== undefined && !categories.has(post.category))
        fail(
          ["blog", "posts", i, "category"],
          `"${post.category}" is not one of the blog's categories`,
        );
    });

    // A published post's page must not take the address of a page (P8.4a).
    // Drafts have no page, and nor does any post while no page shows the list.
    const blog = blogPage(spec);
    if (blog) {
      const pageSlugs = new Set(spec.pages.map((p) => p.slug));
      const published = new Set(publishedPosts(spec.blog));
      spec.blog.posts.forEach((post, i) => {
        const slug = postPageSlug(blog.slug, post.slug);
        if (published.has(post) && pageSlugs.has(slug))
          fail(
            ["blog", "posts", i, "slug"],
            `The post's address /${slug} is a page's address already`,
          );
      });

      // Nor may a page take the address of one of the list's later pages
      // (P8.4b). Only lists of more than one page have those. A postsPerPage
      // out of range is refused at its own field; it would count to Infinity
      // here (found in P8.5a), so no list page is counted then.
      const perPage = spec.blog.settings.postsPerPage;
      const perPageValid =
        Number.isInteger(perPage) && perPage >= 1 && perPage <= 100;
      const pages = perPageValid ? listPageCount(published.size, perPage) : 1;
      const listSlugs = new Set<string>();
      for (let n = 2; n <= pages; n++)
        listSlugs.add(listPageSlug(blog.slug, n));
      // Nor the address of a category's page (P8.8): one list per category
      // with published posts, paged the same way.
      for (const list of categoryLists(spec.blog)) {
        const count = perPageValid
          ? listPageCount(list.posts.length, perPage)
          : 1;
        for (let n = 1; n <= count; n++)
          listSlugs.add(categoryPageSlug(blog.slug, list.slug, n));
      }
      spec.pages.forEach((page, p) => {
        if (listSlugs.has(page.slug))
          fail(
            ["pages", p, "slug"],
            `/${page.slug} is the address of a page of the blog's post list`,
          );
      });
    }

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

    // A form must not post to the site's own domain (it would need our
    // servers or the client's host, and break on export).
    spec.forms.forEach((form, f) => {
      const problem = ownDomainProblem(form.endpoint, spec.meta.domain);
      if (problem) fail(["forms", f, "endpoint"], problem);
    });

    // A hidden field or the honeypot must not reuse the name of a field the
    // visitor fills in, or of each other (the answer would be overwritten).
    spec.forms.forEach((form, f) => {
      const visible = new Set(form.fields.map((field) => field.id));
      for (const name of Object.keys(form.hiddenFields ?? {})) {
        if (visible.has(name)) {
          fail(
            ["forms", f, "hiddenFields"],
            `The hidden field "${name}" has the same name as a field of the form`,
          );
        }
      }
      if (form.honeypot !== undefined) {
        if (
          visible.has(form.honeypot) ||
          form.honeypot in (form.hiddenFields ?? {})
        ) {
          fail(
            ["forms", f, "honeypot"],
            `The honeypot "${form.honeypot}" has the same name as another field of the form`,
          );
        }
      }
    });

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
export type Page = z.infer<typeof pageSchema>;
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
