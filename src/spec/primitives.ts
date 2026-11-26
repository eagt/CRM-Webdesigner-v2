import { z } from "zod";

/**
 * Building blocks shared by `schema.ts` and `sections.ts`. Nothing here knows
 * about the shape of the spec itself.
 */

/** Identifier used across the spec (sites, pages, sections, media, forms...). */
export const idSchema = z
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
export const slugSchema = z
  .string()
  .regex(
    new RegExp(`^${SEGMENT}$`),
    "Use lowercase letters, numbers and hyphens",
  );

/**
 * A page path without leading or trailing slash, e.g. `about` or
 * `services/web-design`. The empty string is the home page.
 */
export const pageSlugSchema = z
  .string()
  .regex(
    new RegExp(`^(?:${SEGMENT}(?:/${SEGMENT})*)?$`),
    "Use lowercase path segments separated by /, no leading or trailing slash",
  );

/** An http(s) URL. */
export const httpUrlSchema = z.url({ protocol: /^https?$/ });

/** An absolute http(s) URL, or a root-relative path such as `/media/a.jpg`. */
export const urlOrPathSchema = z.union([
  httpUrlSchema,
  z
    .string()
    .regex(/^\/(?!\/)\S*$/, "Use an http(s) URL or a path starting with /"),
]);

/** A root-relative path for redirects, e.g. `/old-page`. */
export const sitePathSchema = z
  .string()
  .regex(/^\/(?!\/)\S*$/, "Use a path starting with /");

export const isoDateTimeSchema = z.iso.datetime();

/** A reference to an entry in `mediaLibrary`. Checked in `siteSpecSchema`. */
export const mediaIdSchema = idSchema;

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour such as #1a73e8");

/** Free-form JSON object. Used where a later task defines the real shape. */
export const jsonObjectSchema = z.record(z.string(), z.json());

// ---------------------------------------------------------------------------
// Link targets (navigation links and section buttons)
// ---------------------------------------------------------------------------

/** Points at a page of this site. Checked in `siteSpecSchema`. */
export const pageTargetSchema = z.strictObject({
  kind: z.literal("page"),
  pageId: idSchema,
});

export const externalTargetSchema = z.strictObject({
  kind: z.literal("external"),
  url: httpUrlSchema,
});

/** BCP 47 language tag, e.g. `en` or `en-GB`. */
export const languageTagSchema = z
  .string()
  .regex(
    /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/,
    "Use a language tag such as en or en-GB",
  );
