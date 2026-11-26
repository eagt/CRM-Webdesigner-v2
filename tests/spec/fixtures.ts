import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SpecMigrationErrorCode } from "@/spec";
import type { Json } from "./helpers";

/**
 * Loads the spec fixtures in `tests/fixtures/spec/` (P1.8).
 *
 * - `valid-*.json`: complete specs that pass `siteSpecSchema`. Together they
 *   cover every section type and variant, every media kind and video source,
 *   both source origins and a spread of design tokens (see `fixtures.test.ts`).
 * - `invalid/*.json`: each one is `valid-small.json` broken in ONE rule family.
 *   The files are plain specs, so they can be fed to any boundary as they are;
 *   what each one must report is in the table in `fixtures.test.ts`.
 */
const DIR = fileURLToPath(new URL("../fixtures/spec", import.meta.url));

const names = (dir: string) =>
  readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.replace(/\.json$/, ""))
    .sort();

const read = (path: string): Json =>
  JSON.parse(readFileSync(path, "utf8")) as Json;

/** Names of the valid fixtures, e.g. `valid-small`. */
export const validFixtureNames = (): string[] => names(DIR);

/** A fresh copy of a valid fixture. */
export const validFixture = (name: string): Json =>
  read(join(DIR, `${name}.json`));

/** Names of the invalid fixtures, e.g. `bad-variant`. */
export const invalidFixtureNames = (): string[] => names(join(DIR, "invalid"));

/** A fresh copy of an invalid fixture. */
export const invalidFixture = (name: string): Json =>
  read(join(DIR, "invalid", `${name}.json`));

/**
 * Specs saved by an OLDER schema version, `old-versions/v<N>-<name>.json`.
 * One for every version below the current one (`v1-studio`, `v1-loose-tokens`).
 * A migration step must add one for the version it migrates from (`src/spec/README.md`, "Schema version and
 * migrations"); `fixtures.test.ts` fails until it does.
 */
export const oldVersionFixtureNames = (): string[] => {
  try {
    return names(join(DIR, "old-versions"));
  } catch {
    return [];
  }
};

/** A fresh copy of an old-version fixture. */
export const oldVersionFixture = (name: string): Json =>
  read(join(DIR, "old-versions", `${name}.json`));

// ---------------------------------------------------------------------------
// The invalid fixtures: one rule family each, and where each must be reported.
// `paths` are the issue paths the schema reports, exactly (a fixture that
// breaks one rule must not break another). `migration` is the code
// `migrateSpec` throws with.
// ---------------------------------------------------------------------------

export interface InvalidCase {
  why: string;
  migration: SpecMigrationErrorCode;
  paths: string[];
}

export const invalidCases: Record<string, InvalidCase> = {
  "unknown-key": {
    why: "a key the schema does not know (a typo) is an error, not dropped",
    migration: "invalid_spec",
    paths: ["meta"],
  },
  "missing-required-key": {
    why: "a required block (blog) is missing",
    migration: "invalid_spec",
    paths: ["blog"],
  },
  "bad-questionnaire-answers": {
    why: "answers with answersVersion must be valid questionnaire answers (an empty name and no services); an object without it is still accepted",
    migration: "invalid_spec",
    paths: [
      "source.questionnaireAnswers.business.name",
      "source.questionnaireAnswers.services.items",
    ],
  },
  "missing-schema-version": {
    why: "no schemaVersion: rejected, never assumed current",
    migration: "missing_version",
    paths: ["schemaVersion"],
  },
  "future-schema-version": {
    why: "a schemaVersion newer than this code is rejected",
    migration: "future_version",
    paths: ["schemaVersion"],
  },
  "duplicate-ids-and-slugs": {
    why: "every id and slug that must be unique is repeated (both copies are reported)",
    migration: "invalid_spec",
    paths: [
      "pages.0.id",
      "pages.1.id",
      "pages.0.slug",
      "pages.1.slug",
      "pages.0.sections.0.id",
      "pages.1.sections.0.id",
      "mediaLibrary.0.id",
      "mediaLibrary.1.id",
      "galleries.0.id",
      "galleries.1.id",
      "forms.0.id",
      "forms.1.id",
      "blog.posts.0.id",
      "blog.posts.1.id",
      "blog.posts.0.slug",
      "blog.posts.1.slug",
      "redirects.0.from",
      "redirects.1.from",
    ],
  },
  "dangling-media-reference": {
    why: "media ids that are not in the library: favicon, section media list, section content, gallery item",
    migration: "invalid_spec",
    paths: [
      "meta.favicon",
      "pages.0.sections.0.media.0",
      "pages.0.sections.0.content.visual",
      "galleries.0.items.0.mediaId",
    ],
  },
  "dangling-page-reference": {
    why: "a navigation link and a button point at a page that does not exist",
    migration: "invalid_spec",
    paths: [
      "navigation.header.0.target.pageId",
      "pages.0.sections.0.content.primaryButton.target.pageId",
    ],
  },
  "dangling-form-reference": {
    why: "a contact section points at a form that does not exist",
    migration: "invalid_spec",
    paths: ["pages.0.sections.0.content.formId"],
  },
  "dangling-gallery-reference": {
    why: "a gallery section points at a gallery that does not exist",
    migration: "invalid_spec",
    paths: ["pages.0.sections.0.content.galleryId"],
  },
  "wrong-media-kind-for-slot": {
    why: "a video in an image-only slot (og image, footer logo), an image in the video slot, a video as a poster",
    migration: "invalid_spec",
    paths: [
      "meta.seo.ogImage",
      "mediaLibrary.2.poster",
      "pages.0.sections.0.content.logo",
      "pages.0.sections.1.content.items.0.video",
    ],
  },
  "media-not-listed-in-section": {
    why: "a section uses a media item in its content but does not list it in its media",
    migration: "invalid_spec",
    paths: ["pages.0.sections.0.content.visual"],
  },
  "bad-form-endpoints": {
    why: "form endpoints that are not third-party https: http, the site's own domain, our Supabase, an IP address, localhost, credentials in the URL, our Vercel",
    migration: "invalid_spec",
    paths: [
      "forms.0.endpoint",
      "forms.1.endpoint",
      "forms.2.endpoint",
      "forms.3.endpoint",
      "forms.4.endpoint",
      "forms.5.endpoint",
      "forms.6.endpoint",
    ],
  },
  "select-without-options": {
    why: "a select field with no options key and one with an empty list",
    migration: "invalid_spec",
    paths: ["forms.0.fields.2.options", "forms.0.fields.3.options"],
  },
  "redirect-to-itself": {
    why: "a redirect whose target is its own source",
    migration: "invalid_spec",
    paths: ["redirects.0.to"],
  },
  "empty-required-text": {
    why: "required text that is an empty string: the site name and a hero heading",
    migration: "invalid_spec",
    paths: ["meta.name", "pages.0.sections.0.content.heading"],
  },
  "bad-variant": {
    why: "a variant that is not in the closed list of its section type",
    migration: "invalid_spec",
    paths: ["pages.0.sections.0.variant"],
  },
  "spacing-not-increasing": {
    why: "spacing steps that repeat a value (so not the fixed scale)",
    migration: "invalid_spec",
    paths: ["design.tokens.spacing.scale"],
  },
  "spacing-not-fixed-scale": {
    why: "a custom spacing scale: it must be exactly 4, 8, 16, 24, 32, 48, 64, 96",
    migration: "invalid_spec",
    paths: ["design.tokens.spacing.scale"],
  },
  "type-scale-off-scale": {
    why: "a ratio that is not in the closed list and a body size that is not a whole number of px",
    migration: "invalid_spec",
    paths: [
      "design.tokens.typeScale.baseSize",
      "design.tokens.typeScale.ratio",
    ],
  },
  "bad-font-family": {
    why: "font names that would break out of CSS (a stray brace and semicolon, quotes)",
    migration: "invalid_spec",
    paths: [
      "design.tokens.fonts.heading.family",
      "design.tokens.fonts.body.family",
    ],
  },
  "bad-motion": {
    why: "a motion step that is not none or subtle",
    migration: "invalid_spec",
    paths: ["design.tokens.motion"],
  },
  "font-size-under-16": {
    why: "a body size under 16px",
    migration: "invalid_spec",
    paths: ["design.tokens.typeScale.baseSize"],
  },
};
