import { tokensToCss } from "./tokens-css";
import type { DesignTokens } from "@/spec";

/**
 * The rules of the page itself, around the sections (P2.8): the page frame and
 * the header navigation. Like the sections, it uses only the custom properties
 * of `tokensToCss`, never a raw colour, font or size. Plain static CSS, no
 * bundler.
 *
 * A first version: the global baseline (skip link, focus audit, 44px audit) is
 * P2.9, which may change this file.
 */
export const SITE_CSS = `
/* The body rule (margin, colours, font) is in the token stylesheet. */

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

.site-header__name {
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: var(--text-lg);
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

.site-header__link:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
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
