import { describe, expect, it } from "vitest";
import {
  adjustColors,
  contrastRatio,
  createDefaultTokens,
  generatePalette,
  TEMPLATES,
  type DesignTokens,
} from "@/spec";
import { SITE_CSS } from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";
import { tokensToCssVariables } from "@/renderer";
import { fixtureSpec } from "./helpers";

/**
 * P2.9: colour contrast of the pairs the stylesheets really use (WCAG 1.4.3
 * text 4.5:1, 1.4.11 non-text 3:1). jsdom has no paint, so axe's `color-contrast`
 * rule is off there; this is the check that stands in for it. The tints are
 * read out of the CSS text (not copied), so changing a percentage in a
 * stylesheet changes what is measured here.
 *
 * What it cannot do: the text of the hero `background` variant sits on a photo.
 * The panel under the text is opaque (the page background), so its contrast
 * does not depend on the photo. The sweep over greys from black to white is
 * kept so that a translucent panel, which would let the photo through, fails
 * here again (the 90% panel it replaced did, for outline button labels).
 */

const CSS = [SITE_CSS, ...readSectionCss()].join("\n");

// ---------------------------------------------------------------------------
// Reading the CSS
// ---------------------------------------------------------------------------

/** The declarations of the first rule whose selector list contains `selector`. */
function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `(?:^|[,}\\n])\\s*${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`,
  ).exec(CSS);
  if (!match) throw new Error(`No rule for ${selector}`);
  return match[1];
}

// ---------------------------------------------------------------------------
// Colour arithmetic (sRGB, as `color-mix(in srgb)` does it)
// ---------------------------------------------------------------------------

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** `share` of `top` over the rest of `under` (a hex), as a hex. */
function mix(top: string, share: number, under: string): string {
  const a = toRgb(top);
  const b = toRgb(under);
  return toHex(a.map((c, i) => c * share + b[i] * (1 - share)) as Rgb);
}

// ---------------------------------------------------------------------------
// The colours the CSS paints, from a set of colour tokens
// ---------------------------------------------------------------------------

type ColorTokens = DesignTokens["colors"];

function tokenColor(colors: ColorTokens, name: string): string {
  switch (name) {
    case "color-background":
      return colors.background;
    case "color-text":
      return colors.text;
    case "color-primary":
      return colors.primary;
    case "color-error":
      return colors.states.error;
    default:
      throw new Error(`The test does not know --${name}`);
  }
}

/**
 * The colour a declaration paints, resolved against `colors`: a token, or a
 * `color-mix(in srgb, <token> N%, <token> | transparent)`. `behind` is what
 * shows through `transparent` (the page background unless said otherwise, for
 * example a photo behind a panel). The first colour in the value is used, so
 * `border: 2px solid color-mix(...)` works.
 */
function paint(
  colors: ColorTokens,
  selector: string,
  property: string,
  behind: string = colors.background,
): string {
  const declaration = new RegExp(`${property}:\\s*([^;]+);`).exec(
    ruleBody(selector),
  );
  if (!declaration) throw new Error(`${selector} has no ${property}`);
  const value = declaration[1].replace(/\s+/g, " ");
  const mixed =
    /color-mix\(\s*in srgb,\s*var\(--([a-z-]+)\)\s+(\d+)%,\s*(?:var\(--([a-z-]+)\)|transparent)\s*\)/.exec(
      value,
    );
  if (mixed) {
    const under = mixed[3] ? tokenColor(colors, mixed[3]) : behind;
    return mix(tokenColor(colors, mixed[1]), Number(mixed[2]) / 100, under);
  }
  const plain = /var\(--([a-z-]+)\)/.exec(value);
  if (plain) return tokenColor(colors, plain[1]);
  throw new Error(`${selector} ${property} paints no token: ${value}`);
}

function surfaces(colors: ColorTokens) {
  const bg = colors.background;
  return {
    bg,
    /** Cards and the contact form. */
    card: paint(colors, ".services--grid .services__item", "background"),
    form: paint(colors, ".contact__form", "background"),
    /** Feature cards and the CTA card (P8.1a), which carries buttons. */
    featureCard: paint(colors, ".features--grid .features__item", "background"),
    ctaCard: paint(colors, ".cta--card .cta__card", "background"),
    /** Pricing plan cards (P8.1c), which carry the plan's button. */
    planCard: paint(colors, ".pricing__plan", "background"),
    /** Testimonial cards (P8.1b): the quote, and the role in muted text. */
    testimonialCard: paint(
      colors,
      ".testimonials--grid .testimonials__item",
      "background",
    ),
    /** The hover tint of the secondary button. */
    hover: paint(colors, ".section-button--secondary:hover", "background"),
    /** The `soft` button background (the same tint the token CSS writes). */
    soft: softBackground(colors),
    /** Muted text colour. */
    muted: paint(colors, ".section-text--muted", "color"),
    /** The border of an input. */
    control: paint(colors, ".contact__control", "border"),
    /** The hero panel over a photo of a given grey (0 to 255). */
    panel: (grey: number) =>
      paint(colors, ".hero__panel", "background", toHex([grey, grey, grey])),
  };
}

/** The soft button background as the token stylesheet writes it. */
function softBackground(colors: ColorTokens): string {
  const tokens = {
    ...createDefaultTokens(),
    colors,
    buttonStyle: "soft" as const,
  };
  const value = tokensToCssVariables(tokens)["--button-bg"];
  const match =
    /color-mix\(in srgb, var\(--color-primary\) (\d+)%, var\(--color-background\)\)/.exec(
      value,
    );
  if (!match) throw new Error(`Unexpected soft button background: ${value}`);
  return mix(colors.primary, Number(match[1]) / 100, colors.background);
}

interface Pair {
  name: string;
  fg: string;
  bg: string;
  required: number;
}

const TEXT = 4.5;
const NON_TEXT = 3;

function pairsFor(colors: ColorTokens): Pair[] {
  const s = surfaces(colors);
  const { text, primary, background } = colors;
  const { error, success } = colors.states;
  const pairs: Pair[] = [];
  const add = (name: string, fg: string, bg: string, required: number) =>
    pairs.push({ name, fg, bg, required });

  // Body text and links on every surface it can sit on.
  for (const [surface, bg] of [
    ["page", background],
    ["card", s.card],
    ["feature card", s.featureCard],
    ["CTA card", s.ctaCard],
    ["testimonial card", s.testimonialCard],
    ["form", s.form],
    ["secondary button hover", s.hover],
    ["soft button", s.soft],
  ] as const) {
    add(`text on ${surface}`, text, bg, TEXT);
  }
  add("muted text on page", s.muted, background, TEXT);
  add("muted text on card", s.muted, s.card, TEXT);
  add("muted text on testimonial card", s.muted, s.testimonialCard, TEXT);

  // Buttons. A solid button's label is the page background on the primary.
  add("solid button label", background, primary, TEXT);
  add("outline button label on page", primary, background, TEXT);
  add("button border on page", primary, background, NON_TEXT);
  add("secondary button border on page", text, background, NON_TEXT);
  add("outline button label on CTA card", primary, s.ctaCard, TEXT);
  add("outline button label on plan card", primary, s.planCard, TEXT);
  add("text on plan card", text, s.planCard, TEXT);
  add("muted text on plan card", s.muted, s.planCard, TEXT);
  add("button border on CTA card", primary, s.ctaCard, NON_TEXT);
  add("secondary button border on CTA card", text, s.ctaCard, NON_TEXT);
  // A disabled button is exempt from 1.4.3 (inactive component); not measured.

  // Messages in the form.
  add("error text on form", error, s.form, TEXT);
  add("error text on page", error, background, TEXT);
  add("success border on page", success, background, NON_TEXT);

  // Controls: input border against the page and the form surface around it.
  add("input border on form", s.control, s.form, NON_TEXT);
  add("input border on input background", s.control, background, NON_TEXT);
  add("invalid input border on form", error, s.form, NON_TEXT);

  // The focus ring (primary, 2px, 2px away) over each surface behind it.
  for (const [surface, bg] of [
    ["page", background],
    ["card", s.card],
    ["CTA card", s.ctaCard],
    ["form", s.form],
    ["hover", s.hover],
  ] as const) {
    add(`focus ring on ${surface}`, primary, bg, NON_TEXT);
  }

  // Skip link: page background on the text colour.
  add("skip link label", background, text, TEXT);

  // The hero panel over every grey photo.
  for (let grey = 0; grey <= 255; grey += 5) {
    const panel = s.panel(grey);
    add(`text on hero panel over grey ${grey}`, text, panel, TEXT);
    add(`outline label on hero panel over grey ${grey}`, primary, panel, TEXT);
    add(`focus ring on hero panel over grey ${grey}`, primary, panel, NON_TEXT);
  }
  return pairs;
}

function failures(colors: ColorTokens): string[] {
  return pairsFor(colors)
    .map((pair) => ({ ...pair, ratio: contrastRatio(pair.fg, pair.bg) }))
    .filter((pair) => pair.ratio < pair.required)
    .map(
      (pair) =>
        `${pair.name}: ${pair.fg} on ${pair.bg} is ${pair.ratio.toFixed(2)}:1, needs ${pair.required}`,
    );
}

// ---------------------------------------------------------------------------

const fixtureNames = ["valid-restaurant", "valid-small", "valid-studio"];

describe("contrast of the colours the stylesheets paint", () => {
  it("passes for the default tokens", () => {
    expect(failures(createDefaultTokens().colors)).toEqual([]);
  });

  it.each(fixtureNames)("passes for the colours of %s", (name) => {
    expect(failures(fixtureSpec(name).design.tokens.colors)).toEqual([]);
  });

  it.each(TEMPLATES.map((template) => [template.id, template] as const))(
    "passes for the palette of template %s, where no brand colour was given",
    (_id, template) => {
      expect(failures(template.tokens.colors)).toEqual([]);
    },
  );

  it("passes for generated palettes, adjusted to pass the token check", () => {
    // What the questionnaire (P3.4) will hand the renderer: one brand colour in.
    const brands = [
      "#e11d48",
      "#ea580c",
      "#ca8a04",
      "#16a34a",
      "#0d9488",
      "#0284c7",
      "#2563eb",
      "#7c3aed",
      "#c026d3",
      "#475569",
      "#000000",
      "#ffffff",
    ];
    const problems = brands.flatMap((brand) =>
      failures(adjustColors(generatePalette(brand)).colors).map(
        (line) => `${brand}: ${line}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it("measures the pairs it claims to (a worse tint is caught)", () => {
    // A near-white text colour on the default light background must fail.
    const colors = createDefaultTokens().colors;
    colors.text = "#cccccc";
    expect(failures(colors).length).toBeGreaterThan(0);
  });

  it("reads the tints from the stylesheet, not from a copy", () => {
    const s = surfaces(createDefaultTokens().colors);
    expect(contrastRatio(s.muted, "#ffffff")).toBeGreaterThan(TEXT);
    expect(ruleBody(".section-text--muted")).toContain("75%");
  });
});
