import { tokensToCss } from "./tokens-css";
import type { DesignTokens } from "@/spec";

/**
 * The rules of the page itself, around the sections (P2.8): the page frame and
 * the header navigation. Like the sections, it uses only the custom properties
 * of `tokensToCss`, never a raw colour, font or size. Plain static CSS, no
 * bundler.
 *
 * It is also the accessibility baseline of the page (P2.9): the skip link, one
 * focus ring for everything that can take focus, and 44px targets. Sections
 * keep their own focus rings and targets, so they stand alone; this is the
 * floor under them. The contrast of every pair used here and in the sections is
 * checked by `tests/renderer/css-contrast.test.ts`.
 */
export const SITE_CSS = `
/* One-page sites: a menu click shows one group alone and fades it in; the
   fade is off for visitors who ask for less motion. */
main[data-single] .page-group:not([data-active]) {
  display: none;
}
@keyframes page-group-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: no-preference) {
  main[data-single] .page-group[data-active] {
    animation: page-group-in 300ms ease-out;
  }
}

/* The body rule (margin, colours, font) is in the token stylesheet. */

/* One visible focus ring for anything that takes keyboard focus (WCAG 2.4.7).
   2px, the primary colour (3:1 on the page, checked with the token contrast
   rules), 2px away from the element so it never hides the element's own border. */
:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

/* Skip link (WCAG 2.4.1): the first focusable element, above the page until it
   takes focus, then a solid bar in the text colour (the page background on it
   has the text colour's 4.5:1). */
.skip-link {
  position: fixed;
  inset-block-start: var(--space-8);
  inset-inline-start: var(--space-8);
  z-index: 10;
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  min-height: var(--space-48);
  padding: 0 var(--space-16);
  background: var(--color-text);
  color: var(--color-background);
  font-family: var(--font-body);
  font-size: var(--text-base);
  font-weight: 600;
  text-decoration: underline;
  transform: translateY(calc(-100% - var(--space-8)));
}

.skip-link:focus {
  transform: none;
}

/* A section's own look (P3.16): the wrapper paints the section's background and
   text colour from the variables it sets, and a class picks each size from the
   type scale. A section with no style has no wrapper, so none of this applies. */
.section-style {
  background: var(--color-background);
  color: var(--color-text);
  font-family: var(--font-body);
}

.section-style--heading-lg :is(h1, h2, h3, h4) {
  font-size: var(--text-lg);
}

.section-style--heading-xl :is(h1, h2, h3, h4) {
  font-size: var(--text-xl);
}

.section-style--heading-2xl :is(h1, h2, h3, h4) {
  font-size: var(--text-2xl);
}

.section-style--heading-3xl :is(h1, h2, h3, h4) {
  font-size: var(--text-3xl);
}

.section-style--heading-4xl :is(h1, h2, h3, h4) {
  font-size: var(--text-4xl);
}

.section-style--body-sm {
  font-size: var(--text-sm);
}

.section-style--body-base {
  font-size: var(--text-base);
}

.section-style--body-lg {
  font-size: var(--text-lg);
}

.section-style--body-xl {
  font-size: var(--text-xl);
}

/* Styled texts and words (P3.17): a span inside the text; sizes are steps of the type scale. */
.text-run--bold {
  font-weight: 700;
}

.text-run--size-sm {
  font-size: var(--text-sm);
}

.text-run--size-base {
  font-size: var(--text-base);
}

.text-run--size-lg {
  font-size: var(--text-lg);
}

.text-run--size-xl {
  font-size: var(--text-xl);
}

.text-run--size-2xl {
  font-size: var(--text-2xl);
}

.text-run--size-3xl {
  font-size: var(--text-3xl);
}

.text-run--size-4xl {
  font-size: var(--text-4xl);
}

/* A section's and a word's own colours in the dark theme (P3.20a). On a site
   with a dark theme a colour that differs between the themes is written as
   var(--if-dark-…, light colour) with its dark shade in --dark-…; these rules
   fill --if-dark-… only in the dark theme, chosen or (with no saved choice)
   the device's. Elsewhere it stays unset and the light colour is used. */
:root[data-theme="dark"] .section-style {
  --if-dark-text: var(--dark-text);
  --if-dark-button: var(--dark-button);
}

:root[data-theme="dark"] .text-run {
  --if-dark-color: var(--dark-color);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) .section-style {
    --if-dark-text: var(--dark-text);
    --if-dark-button: var(--dark-button);
  }

  :root:not([data-theme="light"]) .text-run {
    --if-dark-color: var(--dark-color);
  }
}

.site-header {
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8) var(--space-24);
  padding: var(--space-8) var(--space-16);
  border-bottom: 1px solid color-mix(in srgb, var(--color-text) 15%, var(--color-background));
}

/* Chosen by the team (meta.stickyHeader): the header stays at the top. It paints
   the page background so the sections do not show through it. */
.site-header--sticky {
  position: sticky;
  top: 0;
  z-index: 10;
  background-color: var(--color-background);
}

/* The header's own look (X.14, design.navbar). Text size and height are steps;
   links keep their full-size targets at every height. */
.site-header--text-sm { font-size: var(--text-sm); }
.site-header--text-base { font-size: var(--text-base); }
.site-header--text-lg { font-size: var(--text-lg); }
.site-header--text-xl { font-size: var(--text-xl); }
.site-header--text-sm .site-header__name { font-size: var(--text-base); }
.site-header--text-base .site-header__name { font-size: var(--text-lg); }
.site-header--text-lg .site-header__name { font-size: var(--text-xl); }
.site-header--text-xl .site-header__name { font-size: var(--text-2xl); }

/* Lined up with the sections: the inner box is the sections' container. */
.site-header--contained {
  padding-inline: 0;
}

.site-header__inner {
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8) var(--space-24);
}

.site-header--short {
  padding-block: 0;
}

.site-header--tall {
  padding-block: var(--space-32);
}

/* The logo (P3.14): a fixed height, the width follows the picture. */
.site-header__logo {
  display: block;
  height: var(--space-32);
  width: auto;
  max-width: 100%;
  object-fit: contain;
}

/* The look of the logo (P3.19, meta.logoStyle): a colour behind it, a size. */
.site-header__logo--filled {
  background-color: var(--logo-background);
  padding: var(--space-4);
  border-radius: var(--radius-control);
}

.site-header__logo--sm {
  height: var(--space-24);
}

.site-header__logo--lg {
  height: var(--space-48);
}

/* The logo for the dark theme (P3.21, meta.darkLogo): the header holds both
   pictures and shows one, by theme: the switch's choice, or (with no saved
   choice) the device's. No script, so the export carries it. Only a site with
   a dark logo has these classes. */
.site-header__logo--dark {
  display: none;
}

:root[data-theme="dark"] .site-header__logo--light {
  display: none;
}

:root[data-theme="dark"] .site-header__logo--dark {
  display: block;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) .site-header__logo--light {
    display: none;
  }

  :root:not([data-theme="light"]) .site-header__logo--dark {
    display: block;
  }
}

.site-header__name {
  gap: var(--space-8);
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: var(--text-lg);
}

/* The theme switch (P3.13): a full-size target, the text colour, no new colours. The
   moon shows while the page is light and the sun while it is dark. */
.theme-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-height: var(--space-48);
  min-width: var(--space-48);
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--color-text) 30%, var(--color-background));
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.theme-toggle[hidden] {
  display: none;
}

.theme-toggle__sun,
.theme-toggle[aria-pressed="true"] .theme-toggle__moon {
  display: none;
}

.theme-toggle[aria-pressed="true"] .theme-toggle__sun {
  display: block;
}

.site-header__link {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  min-height: var(--space-48);
  min-width: var(--space-48);
  padding: 0 var(--space-8);
  color: var(--color-text);
  text-decoration: none;
}

.site-header__link:hover,
.site-header__link[aria-current="page"] {
  text-decoration: underline;
}

.site-header__list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}

.site-main {
  display: block;
}

/* <main> takes focus only from the skip link (tabindex -1): it is not a
   control, and a ring around the whole page would not tell anyone anything. */
.site-main:focus {
  outline: none;
}
`.trimStart();

/**
 * The whole stylesheet of a page: the token custom properties first, then the
 * page frame, then the section stylesheets in the order `sectionStylesheets`
 * lists them (shared rules first). `sectionCss` is their text, in that order.
 */
export function siteCss(
  tokens: DesignTokens,
  sectionCss: readonly string[],
): string {
  const css = [tokensToCss(tokens), SITE_CSS, ...sectionCss].join("\n");
  // The CSS goes inside a <style> element: a closing tag would end it early.
  if (/<\/style/i.test(css)) {
    throw new RangeError("The stylesheet must not contain a closing style tag");
  }
  return css;
}
