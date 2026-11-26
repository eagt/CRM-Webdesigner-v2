# src/spec

The site spec: Zod schemas, the TypeScript types inferred from them, spec versioning (`schemaVersion`, migrations) and the diff utility.

**Principle:** the spec is the single source of truth. Everything that reads or writes a spec validates it with the schemas here.

**Belongs here:** schemas, inferred types, `migrateSpec`, diffing, and pure helpers over a spec.

**Must not:** import from any other `src/` folder (enforced by lint), use React or Next.js, touch the database, or call the network. It must run unchanged in the browser, on the server and in an export build.

## Current contents

- `schema.ts`: `siteSpecSchema` (the whole spec, brief section 5), the block schemas in `specBlocks`, the cross-block rules, and the inferred types (`SiteSpec`, `Page`, ...). Import from `@/spec`.
- `sections.ts`: `sectionSchema`, a discriminated union on `type` (the 12 core types plus the `blogPost` and `custom` placeholders), `sectionVariants` (allowed variants per type), `sectionTypes`, `sectionRefs` and the types `Section`, `SectionType` and `SectionOf<"hero">`.
- `media.ts`: `mediaItemSchema`, a union of image and video entries (`kind`), the four video sources, and the types `MediaItem`, `ImageMedia`, `VideoMedia`, `MediaKind`.
- `primitives.ts`: ids, slugs, URLs, colours and link targets shared by the two files above. Internal; not exported from `@/spec`.

## Rules for the schema

- **Strict objects.** An unknown key is an error, never silently dropped. Stripping on write would lose data without anyone noticing, and a typo in a field name would pass. When the shape changes, add a migration (P1.3) instead of loosening the schema.
- **No defaults.** Every key is required unless marked `.optional()`, so what is parsed is exactly what is stored.
- **Cross-block rules** live in the `superRefine` on `siteSpecSchema`: ids and slugs are unique, and references (media ids, navigation page ids) resolve. Issues carry the path of the offending item.
- Types are inferred (`z.infer`), never written by hand. `tests/spec/types.test.ts` pins them; `pnpm typecheck` runs it.
- Tests put sample specs in `tests/fixtures/spec/`. Edit a copy of a valid one to make an invalid one (see `tests/spec/helpers.ts`).

## Sections

- Every section has the same envelope (`id`, `type`, `variant`, `content`, `media`, `visible`, `anchorId`). `type` selects the content schema and the allowed variants.
- **Variants are closed lists** (`sectionVariants`). Adding one is additive; renaming or removing one needs a migration (P1.3).
- **Text is plain text**, never HTML; paragraphs are separated by a blank line. A required text is non-empty. An optional text is absent or non-empty, never `""`.
- **Ids in content** (media, page, form, gallery) are checked in `siteSpecSchema`. A media id used in `content` must also be listed in the section's `media`, so `media` stays a reliable index of what a section uses. `sectionRefs(section)` lists them.
- **Media slots say what they accept.** `visual` (hero, about, CTA) and gallery items take an image or a video; every other slot (logo, avatar, photo, og image, favicon, blog cover...) takes an image only. A video's poster must be an image.
- **Video sources:** `upload` (our storage, copied on export), `url` (client-hosted, link kept), `youtube` and `vimeo` (provider id only, so the renderer builds the embed address itself and no arbitrary iframe address can be stored).
- **Links** live in `navigation`, not in section content (the footer section has none). Buttons target a page, an external URL or an anchor on the same page.
- **Adding a section type:** add its entry to `sectionVariants`, its schema to the union, and a case to `sectionRefs` (the compiler flags a missing case), then add an example and bad-content cases in `tests/spec/`.
- **Placeholders** `blogPost` (P8.4) and `custom` (P8.3) accept only empty content, so nothing can be stored in a shape those tasks may change.
