import type { Locator } from "@playwright/test";

/**
 * Painted contrast, measured in the browser (UI2.3).
 *
 * Colours are resolved on a canvas, so `oklch`, `color-mix` and alpha become
 * real pixels, and each ancestor's background is blended over the one below it
 * (opacity of the element itself is not applied: the specs measure rest, hover
 * and focus states, not fades). The page is white.
 */

/** Text against its own painted background; 4.5 is the AA bar for text. */
export function paintedTextContrast(element: Locator): Promise<number> {
  return element.evaluate((el) => {
    const c = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    const paint = (color: string, under: number[]) => {
      c.fillStyle = `rgb(${under.join(",")})`;
      c.fillRect(0, 0, 1, 1);
      c.fillStyle = color;
      c.fillRect(0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    let bg = [255, 255, 255];
    const ancestors: Element[] = [];
    for (let p: Element | null = el; p; p = p.parentElement)
      ancestors.unshift(p);
    for (const p of ancestors)
      bg = paint(getComputedStyle(p).backgroundColor, bg);
    const fg = paint(getComputedStyle(el).color, bg);
    const lum = (rgb: number[]) =>
      rgb
        .map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        })
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(bg), lum(fg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  });
}

export interface FocusIndicator {
  /** Border colour against the page behind the element (0 if no border). */
  border: number;
  /** The outline against the page behind it (0 if none). */
  outline: number;
  /** The widest ring (box-shadow spread) against the page behind it. */
  ring: number;
  /** The best of the three: WCAG 2.2 asks 3:1 for a focus indicator. */
  best: number;
}

/**
 * The focus indicator of an element that has keyboard focus, against the
 * painted background of its parent chain.
 */
export function focusIndicatorContrast(
  element: Locator,
): Promise<FocusIndicator> {
  return element.evaluate((el) => {
    const c = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    const paint = (color: string, under: number[]) => {
      c.fillStyle = `rgb(${under.join(",")})`;
      c.fillRect(0, 0, 1, 1);
      c.fillStyle = color;
      c.fillRect(0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    const lum = (rgb: number[]) =>
      rgb
        .map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        })
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    let page = [255, 255, 255];
    const ancestors: Element[] = [];
    for (let p = el.parentElement; p; p = p.parentElement) ancestors.unshift(p);
    for (const p of ancestors)
      page = paint(getComputedStyle(p).backgroundColor, page);
    const style = getComputedStyle(el);
    const border =
      parseFloat(style.borderTopWidth) > 0
        ? ratio(paint(style.borderTopColor, page), page)
        : 0;
    const outline =
      style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0
        ? ratio(paint(style.outlineColor, page), page)
        : 0;
    let ring = 0;
    const shadow =
      /((?:oklab|oklch|lab|lch|hsla?|rgba?|color)\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/g;
    for (const m of style.boxShadow.matchAll(shadow)) {
      if (parseFloat(m[5]) > 0)
        ring = Math.max(ring, ratio(paint(m[1], page), page));
    }
    return { border, outline, ring, best: Math.max(border, outline, ring) };
  });
}
