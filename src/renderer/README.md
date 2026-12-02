# src/renderer

Turns a spec into pages: spec → pages → sections. Used by the live preview, the published site and the static export.

**Principle:** an exported site must run without our servers. The renderer must render statically, with no runtime calls to our servers.

**Belongs here:** page and layout composition, which sections a page renders, navigation, link addresses, the page head, and token-to-CSS output. (The registry that maps `type` and `variant` to a component is `SectionView` in `src/sections`; the renderer uses it.)

**Must not:** import from `crm`, `ai`, `editor` or `export` (enforced by lint), read the database, or call our APIs. Data comes in as a validated spec.

## A section's own look (P3.16)

- `section.style` (colours, two fonts, two sizes, all optional, all from the design system) is written by `StyledSection` in `SitePage.tsx`: a section with a style gets one wrapper `div` (`data-section-style`) that sets `--color-background`, `--color-text`, `--color-primary`, `--font-heading` and `--font-body` for that section only, and a class per size (`section-style--heading-3xl`, `section-style--body-lg`). A section with no style has no wrapper. The wrapper's own rules (background, text colour, sizes) are in `SITE_CSS`, using only tokens.
- The fonts a page's sections choose are loaded with the site's (`pageHead`, `googleFontsCssUrl(fonts, extra)`).

## Theme switch and logo (P3.13, P3.14)

- `tokensToCss` writes the `dark` palette of `design.tokens.darkColors` as `:root[data-theme="dark"]`, and again under `@media (prefers-color-scheme: dark)` for a visitor with no saved choice. A site with no `darkColors` gets nothing new.
- `THEME_SCRIPT` (`theme.ts`) is one plain ES5 script in the `<head>` of a page that has a switch: it applies the saved choice before the first paint, shows the hidden button and keeps `aria-pressed` right. It needs no server, so the export carries it as it is. The button is `.theme-toggle` in the header, named "Dark Theme".
- `meta.logo` shows as a picture before the site name in the header link (empty alt text: the name is the link's name). `meta.favicon` is the browser-tab icon.

## Current contents

- `page.ts` (P2.8): `planPage(spec, slug, options)` and `planSite(spec, options)`, a pure function from a validated spec to a `PagePlan`: the head data, the sections to render (`main`, then `footers`), the sections left out and why (`skipped`), the header navigation, the home address and the section context. No HTML yet. Also `findPage`, `pageSlugs`, `RenderOptions`.
- `links.ts` (P2.8): `pageHref`, `createHrefOf` (the `hrefOf` of `SectionContext`), `pageFilePath` and the two link styles. See "Links".
- `head.ts` (P2.8): `pageHead` (title with the template, description, language, og image, favicon, font address) and `applyTitleTemplate`.
- `SitePage.tsx` (P2.8, P2.9): `PageBody` (skip link, header navigation, `<main>`, footers; `MAIN_ID`), `PageStyles` (font link and stylesheet) and `PageDocument` (the whole `<html>`). They read only a `PagePlan`, so the editor preview can use them too.
- `css.ts` (P2.8, P2.9): `siteCss(tokens, sectionCss)` (the whole stylesheet of a page) and `SITE_CSS` (the page frame, the header navigation, the skip link and the page-wide focus ring, written with tokens only).
- `strings.ts` (P2.9): `pageText`, the words the page adds (skip link text, the name of the main navigation), in one place so a later task can translate them.
- `tokens-css.ts` (P2.4): `tokensToCss(tokens)` (the token stylesheet as one string) and `tokensToCssVariables(tokens)` (name to value, for a live preview that sets styles directly). Pure string-building, deterministic, and safe: the tokens are parsed with `tokensSchema` first and anything invalid throws a `RangeError` instead of reaching the output. See "Tokens to CSS" below.
- `type-scale.ts` (P2.4): `typeScaleSteps`, `typeStepValue`, the step names (`TYPE_STEPS`) and the fluid range (`FLUID_MIN_VIEWPORT` 320, `FLUID_MAX_VIEWPORT` 1280).
- `index.ts`: the public names, all pure (no `node:` import, no `react-dom/server`). Import from `@/renderer`. The export (`src/export`) imports the same functions, so the preview, the published site and the exported site share one page builder.
- `html.ts` (P2.8): **`@/renderer/html`**, not in the index. `renderPageHtml(spec, slug, options)` and `renderSiteHtml(spec, options)` give the complete static HTML (`<!DOCTYPE html>` and all) and `parseSiteSpec`. They import `react-dom/server`, which a Next Server Component may not import, so they stay out of the index. Use them from tests, the export and scripts.
- `section-css.ts` (P2.8): **`@/renderer/section-css`**, not in the index. `readSectionCss()` reads the section `.css` files from disk, in `sectionStylesheets` order. Node only.

## Spec to pages to HTML (P2.8)

```ts
const spec = siteSpecSchema.parse(json); // the renderer takes a validated spec
const plan = planPage(spec, "services", { basePath: "/site" }); // data: head, sections, nav, context
// In React (the dev site, the editor preview): <PageBody plan={plan} /> inside your own <html>
// As a file (tests, the export):
const html = renderPageHtml(json, "services", { sectionCss: readSectionCss() });
```

- **Pure and static.** Nothing here reads a database, calls an API, or looks at the clock or at randomness. The same spec and options give the same bytes (tested), so the export reuses it. `renderPageHtml` and `renderSiteHtml` take `unknown` and parse with `siteSpecSchema` first (a bad spec throws a `ZodError`); `planPage` and the React components take the typed `SiteSpec` and trust it.
- **Pages.** A page is found by its slug; the home page has slug `""`. In an export a page is the `index.html` of its folder (`pageFilePath`: `index.html`, `about/index.html`, `visit/find-us/index.html`).
- **Sections.** Rendered in spec order through `SectionView`. A section with `visible: false` is **left out** (the live site and the export); `includeHidden: true` renders it anyway, for the editor preview. A type without a component yet (`features`, `pricing`, ... until P8.1) is left out too. Both are listed in `PagePlan.skipped` with the reason, so the editor can say why a section is not shown. **Footer sections come after `<main>`** whatever their place in the list, so the footer is the page's `contentinfo` landmark and not nested in `main`.
- **Page layout.** The skip link, `<header class="site-header">` with the site name (a link home) and `<nav aria-label="Main">` (only when `navigation.header` is not empty), `<main id="main" tabindex="-1">`, then the footers. See "Accessibility baseline".
- **Head.** `lang` from `meta.language`; title = `seo.titleTemplate` with `%s` replaced by the page's `seo.title` or `title` (a template without `%s` is used as it is); description from the page or the site; `og:` and Twitter tags; `noindex` from the page's `seo.noIndex`; the og image and favicon from the media library (an image only). An og image whose address is a path gets the site's `meta.domain` in front when there is one; without a domain the stored value is kept (P11.4 writes the final address when a site is published).
- **Fonts.** `fonts: "google"` (default, the live site and the preview): a `<link>` to `googleFontsCssUrl(fonts)` plus two `preconnect` links. `uncuratedGoogleFonts` is checked first: a Google family outside the curated list gets **no** address (the stack falls back to a system font) and is named in `head.uncuratedFonts`, so the editor can tell the user. `fonts: "none"` (the export): no Google address at all; P9.10 adds the self-hosted `@font-face` rules.
- **Stylesheet.** One `<style>` element holding, in this order, the token stylesheet (`tokensToCss`), `SITE_CSS`, then the section files in `sectionStylesheets` order (shared first). Or, with `stylesheetHref`, a `<link rel="stylesheet">` to a file that holds the same text (`siteCss(tokens, sectionCss)`), which is what an export will write. The CSS text is ours (validated tokens, static files), and `siteCss` refuses text that contains a closing style tag. It is written with `dangerouslySetInnerHTML` because React would escape characters inside `<style>`.
- **The section files are read from disk** (`readSectionCss`, from `src/sections` under the working directory), because the sections import no CSS and the export has no bundler. That is fine where pages are built (a build, a test, a script). A deployed function that renders at run time, such as the export in P9, must ship those files with it (Next's `outputFileTracingIncludes`) or pass the text in `sectionCss` some other way.

### Accessibility baseline (P2.9)

What the page guarantees; the sections add their own on top (see `src/sections/README.md`).

- **Skip link** (WCAG 2.4.1). `<a class="skip-link" href="#main">Skip to main content</a>` is the first element of the body, so the first Tab stop, with or without a header. It sits above the screen until it takes focus, then shows as a 48px bar in the text colour (page background on it: the text colour's 4.5:1). `<main id="main" tabindex="-1">` is its target: the `-1` moves focus into `<main>` in every browser, and `.site-main:focus` has no outline because `<main>` is not a control. The preview (P4) renders `PageBody` inside its own document: a `#main` link there stays inside that document.
- **Landmarks.** `banner` (the `<header>`, a direct child of `<body>`, only when the spec has a header navigation), `navigation` (each `<nav>` named: "Main", "Footer"), one `main`, and `contentinfo` (the footer section, after `<main>`). Section `<header>`s sit inside `<section>`, so they are not banners.
- **Headings.** The hero is the page's one `h1`; a page without a hero starts at `h2` (WCAG does not require an `h1`; a page without a hero is for the editor to flag, not a failure). Levels never skip downwards.
- **Focus** (WCAG 2.4.7, 2.4.11). One page-wide rule, `:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px }`, so anything that takes focus, including a control a later section forgets to style, shows a ring. The ring is the primary colour: the token checker (P2.3) already holds it to 3:1 against the page background, and `css-contrast.test.ts` measures it on every surface the sections paint. Nothing is sticky or fixed except the skip link while it has focus and, only when the team turns on `meta.stickyHeader`, the header (short, and outside the sections). Recheck 2.4.11 (Focus Not Obscured) if the header grows. (In WCAG 2.2, 2.4.11 is Focus Not Obscured, AA; the 2px ring also meets the size and contrast of 2.4.13 Focus Appearance, AAA.)
- **Targets.** The header links are 48px; the skip link 48px. The sections' controls are 44px (WCAG 2.5.8 asks 24px at AA). A checkbox is a 24px box whose label is a 44px-high target that toggles it.
- **Contrast.** `tests/renderer/css-contrast.test.ts` reads the tints out of the stylesheets and measures every text and non-text pair for the default tokens, the fixtures and generated palettes. A disabled control is exempt (WCAG 1.4.3 inactive components). Text on the hero's photo cannot be computed, so the hero `background` variant puts its text on an **opaque** panel in the page background colour: contrast no longer depends on the photo (a 90% panel let a dark photo push an outline button label below 4.5:1).
- **Reduced motion.** `tokens-css.ts` (P2.4) writes the `prefers-reduced-motion: reduce` block.

### Links

`links: "root"` (default) writes absolute paths under an optional `basePath` (`/`, `/about`, `/site/about`); the home page under a base path is the base itself. `links: "relative"` (the export) writes paths from the page that holds the link, one `../` per slug segment, ending in `/`: `./`, `about/`, `../contact/`, `../../visit/find-us/`. That needs a host that serves a folder's `index.html` (every static host does); a page opened straight from disk shows only the home page. An anchor is `#id`, an external target its URL, in both. A page id that is not in the spec throws (a validated spec cannot hold one).

### The dev site (`src/app/(site)/dev/site`)

Every `valid-*.json` fixture of `tests/fixtures/spec` is built as a static site at `/dev/site/<fixture>/<slug>` (for example `/dev/site/valid-studio/services`, `/dev/site/valid-restaurant/visit/find-us`). It is its own root layout (a route group), so `<html lang>` is the spec's language; the layout puts `PageStyles` in the head, the page puts `PageBody` in the body, and `generateMetadata` writes the title and social tags from `pageHead`. Every page is generated at build time (no spec is read, no server called per request) and carries `noindex`. P2.10's screenshot tests open these addresses. A further site, `variants` (`/dev/site/variants/<type>-<variant>`, made in `variants.ts` from two fixtures), has one page per section variant for the screenshots. A third, `template-essential` (`essential-site.ts`), is a questionnaire site built with the first template (P3.5) from the bakery answers and the recorded AI text, for its screenshot. Do not name a file in that folder `template.ts`: Next treats it as the segment's template component and the build fails when it prerenders. The CRM's own pages are in the `(app)` group.

## Tokens to CSS

`tokensToCss(DEFAULT_TOKENS)` gives, in this order: a `:root` block with every custom property, one `body` rule, and a `prefers-reduced-motion: reduce` block. The names are the contract with the section components (`src/sections` may use only these, never a raw value):

| Group  | Properties                                                                                                  | From                                                                                                                                                      |
| ------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour | `--color-primary`, `-secondary`, `-background`, `-text`, `-success`, `-warning`, `-error`, `-info`          | `colors` (lower-cased hex)                                                                                                                                |
| Font   | `--font-heading`, `--font-body`                                                                             | `fonts` (`"Family", ` then the fallback of its category: `system-ui, sans-serif` or `Georgia, "Times New Roman", serif`; `fontFallbackStack` in `@/spec`) |
| Type   | `--text-sm`, `-base`, `-lg`, `-xl`, `-2xl`, `-3xl`, `-4xl`, `--leading-body` (1.5), `--leading-tight` (1.2) | `typeScale`                                                                                                                                               |
| Space  | `--space-4`, `-8`, `-16`, `-24`, `-32`, `-48`, `-64`, `-96` (in `rem`)                                      | `spacing.scale`                                                                                                                                           |
| Radius | `--radius-control` (buttons, inputs), `--radius-surface` (cards, images)                                    | `radius` (`RADIUS_VALUES`)                                                                                                                                |
| Shadow | `--shadow-surface` (resting), `--shadow-raised` (hover, menus)                                              | `shadows` (`SHADOW_VALUES`)                                                                                                                               |
| Button | `--button-bg`, `--button-fg`, `--button-border`                                                             | `buttonStyle`                                                                                                                                             |
| Motion | `--motion-duration`, `--motion-distance`, `--motion-easing`                                                 | `motion` (`MOTION_VALUES`)                                                                                                                                |

- **Type scale.** Steps are `sm`, `base`, then six up, each the one before times `ratio`, in px rounded to two decimals (`4xl` is the page heading; with 16px and 1.25 the steps are 14*, 16, 20, 25, 31.25, 39.06, 48.83). *`sm` is floored at 14px. **The body (`base`) is exactly `baseSize` at every viewport, so it is never under 16px.** With `fluid: true`, each step above the body is `clamp(min, intercept rem + slope vw, max)`: a straight line from half of its distance above the body at 320px to its full size at 1280px, held outside that range (`--text-lg` for 16px and 1.25: `clamp(1.125rem, 1.0833rem + 0.2083vw, 1.25rem)`). With `fluid: false`, one `rem` length per step at the full size (large steps may be wide on a 320px screen; the screenshot tests, P2.10, show it). Sizes are in `rem` (1rem = 16px, the browser default) so a visitor's font size setting still scales them (WCAG 1.4.4), and the `vw` part always comes with a `rem` part so browser zoom works.
- **Breakpoints** are in `@/spec` (`BREAKPOINTS`: 640, 768, 1024, 1280, 1536; `OPTIONAL_BREAKPOINTS`: 480; `breakpointQuery(name)` gives `(min-width: Npx)`). They are not CSS custom properties because CSS cannot use a custom property inside `@media`; a section stylesheet writes one of these numbers, mobile-first (`min-width` only). They live in `spec`, not here, because `sections` may not import `renderer`.
- **Buttons.** `solid`: primary fill, the background colour as label. `outline`: no fill, primary label and border. `soft`: an 8% tint of the primary over the background with the text colour as label (a deliberately light tint; P2.9 checks button states for contrast).
- **Reduced motion (WCAG 2.3.3).** The block is written for every `motion` value. It sets the motion properties to zero and cuts any animation, transition or smooth scroll short (`0.01ms !important`; the one use of `!important`, a safety net for anything that ignores the token).
- **Fonts.** The builder only names the fonts. How a visitor's browser gets them is `googleFontsCssUrl(tokens.fonts)` in `@/spec` (P2.5); the page puts that address in a `<link>` after checking `uncuratedGoogleFonts` (see "Spec to pages to HTML").
- **Not here:** the global accessibility baseline: skip link, focus audit and touch-target audit (P2.9).
