# src/spec

The site spec: Zod schemas, the TypeScript types inferred from them, spec versioning (`schemaVersion`, migrations) and the diff utility.

**Principle:** the spec is the single source of truth. Everything that reads or writes a spec validates it with the schemas here.

**Belongs here:** schemas, inferred types, `migrateSpec`, diffing, and pure helpers over a spec.

**Must not:** import from any other `src/` folder (enforced by lint), use React or Next.js, touch the database, or call the network. It must run unchanged in the browser, on the server and in an export build.

## Current contents

- `schema.ts`: `siteSpecSchema` (the whole spec, brief section 5), the block schemas in `specBlocks`, the cross-block rules, and the inferred types (`SiteSpec`, `Page`, ...). Import from `@/spec`.
- `sections.ts`: `sectionSchema`, a discriminated union on `type` (the 12 core types plus the `blogPost` and `custom` placeholders), `sectionVariants` (allowed variants per type), `sectionTypes`, `sectionRefs` and the types `Section`, `SectionType` and `SectionOf<"hero">`.
- `media.ts`: `mediaItemSchema`, a union of image and video entries (`kind`), the four video sources, and the types `MediaItem`, `ImageMedia`, `VideoMedia`, `MediaKind`.
- `endpoint.ts`: `endpointProblem` and `ownDomainProblem` (why a form endpoint is not allowed, or `null`), and the first-party host lists `FIRST_PARTY_DOMAINS` and `FIRST_PARTY_HOST_PATTERNS`. See "Form endpoints" below.
- `tokens.ts`: `tokensSchema` (the design tokens), the scales (`SPACING_SCALE`, `TYPE_SCALE_RATIOS`, `RADIUS_STEPS`, `SHADOW_STEPS`, `BUTTON_STYLES`, `MOTION_STEPS`, `FONT_SOURCES`, base size and font name limits), `DEFAULT_TOKENS`, `createDefaultTokens()` and the token types. See "Design tokens" below.
- `palette.ts`: `generatePalette(primary) -> Palette` (one primary colour in, the whole `design.tokens.colors` block out), `PALETTE_CONTRAST` and the `Palette` type. See "Palette generator" below.
- `color.ts`: the colour maths under it (hex, OKLCH, WCAG relative luminance and contrast ratio, gamut mapping). Internal; not exported from `@/spec`. P2.3 builds the public contrast checker on it.
- `version.ts`: `CURRENT_SCHEMA_VERSION`, the version of the spec shape this code writes (2).
- `migrate.ts`: `migrateSpec(input) -> SiteSpec`, the runner `createMigrator`, the step types and `SpecMigrationError`. See "Schema version and migrations" below.
- `migrations.ts`: `specMigrations`, the real history: one pure step per version (today `1`, the move to version 2).
- `diff.ts`: `diffSpecs(before, after) -> SpecDiff`, `isSpecDiffEmpty`, `REVISION_META_KEYS` and the result types (`ValueChange`, `CollectionDiff`, `SectionsDiff`...). See "Version diff" below.
- `primitives.ts`: ids, slugs, URLs, colours and link targets shared by the two files above. Internal; not exported from `@/spec`.

## Rules for the schema

- **Strict objects.** An unknown key is an error, never silently dropped. Stripping on write would lose data without anyone noticing, and a typo in a field name would pass. When the shape changes, add a migration (see below) instead of loosening the schema.
- **No defaults.** Every key is required unless marked `.optional()`, so what is parsed is exactly what is stored.
- **Cross-block rules** live in the `superRefine` on `siteSpecSchema`: ids and slugs are unique, and references (media ids, navigation page ids) resolve. Issues carry the path of the offending item.
- Types are inferred (`z.infer`), never written by hand. `tests/spec/types.test.ts` pins them; `pnpm typecheck` runs it.
- Tests put sample specs in `tests/fixtures/spec/` (see "Fixtures" below). To test one rule, edit a copy of a valid one (see `tests/spec/helpers.ts`).

## Schema version and migrations

- **`schemaVersion`** is the first key of the spec, outside `meta`. It is the version of the spec's _shape_. `meta.version` is something else: the revision counter of one site. Never mix them up.
- `siteSpecSchema` accepts only the current version. Anything read from storage, an import or an API goes through **`migrateSpec(input)`**, which returns a validated `SiteSpec` or throws `SpecMigrationError`. Never `parse` a stored spec directly.
- **Version 1** was the first shape saved. Nothing was saved before P1.3, so the earlier drafts of the shape (before `kind` on media and `visual` on hero, about and CTA) need no migration.
- **Version 2** (P2.1) is the real design token schema (see "Design tokens"). Its step is `specMigrations[1]`; fixtures of version 1 are in `tests/fixtures/spec/old-versions/`.
- **A spec with no `schemaVersion` is rejected** (`missing_version`), not assumed to be current. No default, same as the rest of the schema. Whatever produces specs (the questionnaire mapping, the scraper mapping, fixtures) must write the field.
- **A spec newer than this code is rejected** (`future_version`) before anything else in it is read. Never guessed at, never downgraded.
- **Steps** are pure functions, one per version, keyed by the version they start from (`specMigrations = { 1: v1 -> v2, ... }`) and applied in order. The runner sets `schemaVersion` after each step; a step does not. Each step gets a deep copy, so the caller's object is never changed. The result is always validated with `siteSpecSchema`.
- **Error codes** (`SpecMigrationError.code`): `not_an_object`, `missing_version`, `invalid_version`, `future_version`, `step_failed` (with `cause`), `invalid_spec` (with `issues`, each with its path). It also carries `fromVersion` and `currentVersion`.
- **Changing the shape** so that an earlier saved spec becomes invalid (renaming or removing a key, tightening a rule, renaming or removing a variant): bump `CURRENT_SCHEMA_VERSION`, change the schema, add the step to `specMigrations`, and keep a spec of the old version in `tests/fixtures/spec/old-versions/` with a test, and a stored one in the integration test (`tests/integration/spec-fixtures.test.ts`). A step is frozen history: it carries its own copy of every value it needs and never imports the live lists (the token lists may change later). Additive changes (an optional key, a new variant) need none of this. `createMigrator` refuses to build with a missing or extra step, so a bump without its step fails on first import. Never edit or remove an old step.
- Tests use `createMigrator` with their own test-only steps (`tests/spec/migrate.test.ts`), so ordering is proven without inventing real history.

## Design tokens

`design.tokens` (`tokens.ts`, P2.1) is the only design input of a site. Sections never hard-code a colour, a font or a space; the renderer turns the tokens into CSS custom properties (P2.4) and components read those. Same rules as the rest: strict objects, no defaults in the schema.

- **Free values, kept well-formed:** the colours (6-digit hex; the palette generator, P2.2, and the contrast checker, P2.3, keep them sensible) and the font family (P2.5 supplies the curated list). A font family is letters, digits, spaces and hyphens, at most 64 characters, starting and ending with a letter or digit, because the name is written into a stylesheet and a font request address and a stored spec must never be able to break out of either.
- **Values from a scale:** `typeScale.ratio` is one of `TYPE_SCALE_RATIOS` (1.125, 1.2, 1.25, 1.333, 1.414, 1.5), `typeScale.baseSize` a whole number from 16 to 24 (never under 16), `spacing.scale` exactly `SPACING_SCALE` (4, 8, 16, 24, 32, 48, 64, 96), and `radius`, `shadows`, `buttonStyle` and `motion` names of steps. The editor (P4.5) offers exactly these lists.
- **The spacing scale is stored but fixed.** Keeping it in the spec makes a stored spec self-describing; pinning it means every site shares one 8px-grid scale (4px for fine detail). A custom scale is rejected at `design.tokens.spacing.scale` with one message naming the fixed scale. Changing the scale later is a version bump and a step.
- **`motion`** is `none` or `subtle`. It is a token, not a per-section field (P1.2). Whatever it says, the renderer honours `prefers-reduced-motion` and turns motion off, and anything that moves on its own needs a pause control (WCAG 2.2.2, 2.3.3). Required, so a spec says what it wants; the 1 → 2 step writes `none` into specs saved before it existed, since a stored site must not start animating.
- **Defaults** are code, not schema: `DEFAULT_TOKENS` (deeply frozen) and `createDefaultTokens()` (an editable copy) are for whatever builds a spec: a neutral blue and grey palette on white where every text colour passes AA, Inter for both fonts, major-third scale on a 16px body with fluid type, medium corners, a light shadow, solid buttons, subtle motion. Parsing never applies them.
- **Changing a list:** adding a ratio, a step name or a font source is additive. Removing or renaming one, or tightening a rule, needs a bump and a step.
- **Version 1 → 2** snaps what version 1 let through: the spacing scale is replaced by the fixed one, the ratio becomes the nearest listed ratio, the body size is rounded, font names lose unsafe characters (a name with nothing usable left is left for the schema to report, never invented), and `motion: "none"` is added. It leaves anything it does not understand untouched so the schema reports it with its path. The three valid fixtures of version 1 differed only in that `valid-studio` had a custom spacing scale ([4, 8, 12, 16, 24, 32, 48, 64, 96, 128]); the valid fixtures were moved to version 2 (the old `valid-studio` is kept as `old-versions/v1-studio.json`).

## Palette generator

`generatePalette(primary)` (`palette.ts`, P2.2) turns one 6-digit hex colour into a full `design.tokens.colors` block: `primary`, `secondary`, `background`, `text` and the four `states`. The result is a valid `Palette` (`DesignTokens["colors"]`), so it drops into a spec as it is. The questionnaire's brand style (P3.4), the URL scraper's colour mapping and the DESIGN.md import all call it; the editor (P4.5) uses it when someone picks a primary.

- **Pure, deterministic, never throws on a valid colour.** Same primary, same palette (no randomness, no clock). Upper and lower case give one palette. Every valid hex, including `#000000`, `#ffffff`, greys, and very light or dark colours, gives a valid palette. Anything that is not `#rrggbb` throws a `RangeError`: validate with `hexColorSchema` at the boundary first, as everywhere else in the spec. It returns a fresh, editable object each call.
- **Colour maths: OKLCH** (lightness, chroma, hue; `color.ts`). The neutral colours keep the primary's hue and only lightness is searched, because in OKLCH lightness does not shift the hue. A colour that does not exist in sRGB keeps its lightness and hue and loses chroma (bisection), instead of being clipped channel by channel.
- **`primary`** is returned as chosen, lower-cased, never adjusted. Whether it can be a link, an outline or a button fill is the contrast checker's question (P2.3).
- **`background`**: a near-white tint of the primary (lightness 0.99, chroma 8% of the primary's, at most 0.01). Always light; there is no dark theme.
- **`text`**: the primary's hue at very low chroma, the lightest colour with at least **14:1** on the background (over AAA's 7:1).
- **`secondary`**: the primary's hue at 30% of its chroma (at most 0.04), the lightest colour with at least **6:1**. A muted, readable companion for secondary text and accents, not a second brand colour. For a muted primary at about the same lightness it can land close to the primary.
- **`states`** have fixed hues so they keep their meaning whatever the brand is: success green (145°), warning amber (75°), error red (27°), info blue (250°), each with a target chroma, each the lightest colour with at least **4.8:1** on the background. A state can land close to the primary only when the primary is that colour (within 25° of the state's hue); otherwise it is at least 0.05 away in OKLab, and the four states are always at least 0.15 apart.
- **How a colour is tuned to the background:** lightness is walked down from 0.9 in steps of 0.005; each step is made, rounded to the hex that will be stored, and its WCAG 2.2 contrast ratio against the background hex is measured; the first to reach the target wins. Measuring the stored hex means rounding never lowers the result under the target. Lightness 0 is black, which passes every target, so the walk always ends.
- **The targets** (`PALETTE_CONTRAST`: text 14, secondary 6, state 4.8) sit above AA's 4.5:1 so a checker that rounds differently still agrees. They are the generator's guarantees, pinned by tests over a 4,096-colour grid. They are not the enforced rule: the AA check on a stored spec, the auto-adjust of a shade and the warning API belong to P2.3.
- **Not covered here (P2.3):** non-text contrast (3:1 for a button border or focus ring), white text on a solid primary button, and a primary too close to the background to see. A pale yellow primary gives a valid, readable palette whose primary the checker will flag.
- **No schema change.** The palette fits the existing colour keys, so there is no `schemaVersion` bump. A new colour token later (an optional key) is additive.
- Tests: `tests/spec/palette.test.ts` and `tests/spec/color.test.ts`.

## Version diff

`diffSpecs(before, after)` takes two validated `SiteSpec` values (the history panel, P4.8, gets them from two `getVersion` calls) and returns plain, JSON-safe data. It is pure, never mutates its inputs, and every value in the result is a copy, so it can be sent to the browser or kept after the specs are gone. `isSpecDiffEmpty(diff)` says whether anything differs.

**Result shape** (every part is always present, empty when nothing changed):

- `meta`, `source`, `design`, `navigation`, `blog.settings`: a list of `ValueChange`, with paths relative to that block (`design`: `["tokens", "colors", "primary"]`).
- `pages`, `mediaLibrary`, `galleries`, `blog.posts`, `forms`, `redirects`: a `CollectionDiff` with `added`, `removed`, `moved` and `changed`. Items are matched by id (redirects by `from`), all unique under the schema. `added` and `removed` carry the whole value and its position; `moved` has `from` and `to`; `changed` has the id and the `ValueChange` list (paths relative to the item). For `pages`, values leave out `sections`. `moved` means the item's position in its list changed.
- `sections`: `added`, `removed`, `moved` and `changed`, with the page and position of each. A section that went to another page, or moved within its page, is `moved`, never `removed` plus `added`. A section that moved and was edited is in both `moved` and `changed`.
- `ValueChange` is `added` (has `after`), `removed` (has `before`) or `changed` (both), with a `path`. An optional object that appears or disappears is one change for the whole object, not one per key.

**Decisions:**

- **Revision fields are ignored.** `meta.version`, `meta.updatedAt` and `meta.updatedBy` (`REVISION_META_KEYS`) are rewritten by the repository on every write (`stampRevision`), so they differ between any two saved versions and say nothing about content. Reporting them would make every diff non-empty, even a restore of identical content or a save with no edit, and a history view could not say "no content changes". Who saved a version, when and as which number is already on the `SiteVersion` the caller holds. `schemaVersion` is not compared either (both sides are migrated to the current one on read). `meta.id` and every other `meta` field are reported.
- **Sections are matched by `id` across the whole site** (the schema makes ids unique site-wide). Pages, media, galleries, forms and blog posts are matched by their `id`. Nothing else in a spec has a unique key, so no other field is used as one (a form field's `id`, a gallery item's `mediaId` and a navigation label are not guaranteed unique).
- **List items have no id, and are not matched by position.** Matching by position would report every item after an inserted one as changed. Lists inside a block (list items in section content, navigation links, form fields, gallery items, tags, free-form lists in `designMd`, a section's `media` list) are aligned by content: items that are equal on both sides stay put (longest common subsequence), and in each stretch between two equal items the leftovers are paired by position and compared field by field. So an edited item shows as the changed field (`["content", "items", 1, "answer"]`), an inserted or deleted item is one `added` or `removed`, and **reordering a list shows as an item removed and added again**, because list items have no identity to prove they are the same item. If per-item ids are added to the schema later (an optional key is additive), matching by them is a change inside `diff.ts` only; the result shape stays.
- **Path rule:** a path is the position in the newer spec. The one exception is a `removed` list item, which has no position there, so it carries its position in the older spec.
- **Moves are the minimum.** Of the items that exist on both sides, those outside the longest run that kept its relative order are reported, so moving one section far away is one move and adding or removing a neighbour never creates a move. For sections only those that stayed on the same page are compared within a page. When two items swap, one is reported (the one outside that run). Moving a whole page does not move its sections.
- **Order is stable.** Object keys are visited alphabetically, so the result does not depend on how the JSON was written (Postgres `jsonb` reorders keys). `added`, `moved` and `changed` are in the newer spec's order, `removed` in the older one's.
- Free-form JSON (`source.questionnaireAnswers`, `design.designMd`) goes through the same value rules.
- No dependency: it is plain code over JSON. Tests: `tests/spec/diff.test.ts`.

## Form endpoints

A form may only post to a third-party service, so an exported site never depends on our servers (core principle 2). `forms[].endpoint` must pass `endpointProblem` (schema level, so `specBlocks.form` checks it alone) and `ownDomainProblem` (in the `siteSpecSchema` `superRefine`, because it needs `meta.domain`). Issues are at `forms.N.endpoint`.

- **Block-list plus https, not an allow-list of providers.** Any form service works (Formspree, Basin, Web3Forms, Getform...). The rule proves an endpoint is not ours, not that it is a real form service.
- **Rejected:** `http://`; a username or password in the URL (it would be saved in the spec and shipped in the exported page); any IP address (this covers loopback, private, link-local, IPv4-mapped IPv6 and the decimal, hex and octal spellings, because the browser's URL parser turns them into one form first); `localhost`, single-label hosts and local-only endings (`.local`, `.internal`, `.lan`...); our hosts; the site's own `meta.domain`, its `www.` form and every subdomain. Relative and `//host` URLs are not absolute URLs, so the URL schema rejects them.
- **Not rejected:** a non-default port on a third-party host. Only the host decides who is contacted, and `localhost:3000` is caught by its host.
- **Our hosts** are `FIRST_PARTY_DOMAINS` (host and subdomains; today `supabase.co`) and `FIRST_PARTY_HOST_PATTERNS` (our Vercel project and team names, whose preview hosts we do not choose). Real host names, not secrets. **When the app gets a custom domain, add it to `FIRST_PARTY_DOMAINS`.**
- **Judged on the text only.** No DNS lookups, because this folder never uses the network. A name that merely resolves to a private address (such as `127.0.0.1.nip.io`) passes here; P9.6 re-checks at export.
- **No version bump:** tightening this rule makes some earlier specs invalid, which the rule in "Schema version and migrations" says needs a bump and a step. Not needed here because no spec had ever been saved when the rule was added (the table is P1.5, the repository P1.6), so nothing existed that could become invalid. Now that specs are stored (`site_versions`, written only by `src/crm/site-repository.ts`), a change like this does need the bump and a step.

## Sections

- Every section has the same envelope (`id`, `type`, `variant`, `content`, `media`, `visible`, `anchorId`). `type` selects the content schema and the allowed variants.
- **Variants are closed lists** (`sectionVariants`). Adding one is additive; renaming or removing one needs a migration.
- **Text is plain text**, never HTML; paragraphs are separated by a blank line. A required text is non-empty. An optional text is absent or non-empty, never `""`.
- **Ids in content** (media, page, form, gallery) are checked in `siteSpecSchema`. A media id used in `content` must also be listed in the section's `media`, so `media` stays a reliable index of what a section uses. `sectionRefs(section)` lists them.
- **Media slots say what they accept.** `visual` (hero, about, CTA) and gallery items take an image or a video; every other slot (logo, avatar, photo, og image, favicon, blog cover...) takes an image only. A video's poster must be an image.
- **Video sources:** `upload` (our storage, copied on export), `url` (client-hosted, link kept), `youtube` and `vimeo` (provider id only, so the renderer builds the embed address itself and no arbitrary iframe address can be stored).
- **Links** live in `navigation`, not in section content (the footer section has none). Buttons target a page, an external URL or an anchor on the same page.
- **Adding a section type:** add its entry to `sectionVariants`, its schema to the union, and a case to `sectionRefs` (the compiler flags a missing case), then add an example and bad-content cases in `tests/spec/`.
- **Placeholders** `blogPost` (P8.4) and `custom` (P8.3) accept only empty content, so nothing can be stored in a shape those tasks may change.

## Fixtures

`tests/fixtures/spec/` holds the specs the tests share (P1.8). Loader and the table of expectations: `tests/spec/fixtures.ts`; tests: `tests/spec/fixtures.test.ts` and `tests/integration/spec-fixtures.test.ts`.

- `valid-*.json`: complete valid specs. Together they use every section type and variant, image and video media with all four video sources, galleries, a blog with drafts, navigation, forms, redirects, both source origins and different design tokens. A test fails if a new section type or variant is added and no fixture uses it, so add one to a fixture then.
- `invalid/*.json`: `valid-small.json` broken in one rule family each. Add one when you add a rule, and its entry (the exact issue paths and the `migrateSpec` code) to `invalidCases` in `tests/spec/fixtures.ts`; a missing entry or a missing file fails the suite.
- `old-versions/v<N>-<name>.json`: specs saved by an older schema version (`v1-studio`, the old `valid-studio`; `v1-loose-tokens`, with every value the version 2 step snaps or cleans). **Raising `CURRENT_SCHEMA_VERSION` requires one for every older version** (a test enforces it), with a test that it migrates to the current shape.
- Every fixture needs a `schemaVersion`, and the valid and invalid ones are kept at the current version (the `future-schema-version` one at 99, `missing-schema-version` has none). Raising the version means updating those files too; an invalid fixture left at an old version would be migrated first and could stop failing.
