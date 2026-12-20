import { z } from "zod";
import { hexColorSchema } from "./primitives";

/**
 * Design tokens (brief section 6, P2.1).
 *
 * The tokens are the only design input of a site. A section component never
 * hard-codes a colour, a font or a space; the renderer turns these values into
 * CSS custom properties (P2.4) and the components read those.
 *
 * What is free and what is chosen from a scale:
 * - **Free:** colours (6-digit hex) and the font family. The palette generator
 *   (P2.2), the contrast checker (P2.3) and the curated font list (P2.5) keep
 *   them sensible; the schema only keeps them well-formed and safe to put in CSS.
 * - **From a scale:** everything else. The type ratio is one of a closed list,
 *   the base size is a whole number of pixels, spacing is one fixed scale,
 *   and radius, shadow, button style and motion are names of steps. The editor
 *   (P4.5) offers exactly these lists, so nobody can type a raw CSS value.
 *
 * Same rules as the rest of the spec: strict objects, no defaults in the
 * schema. The defaults are plain values below, for code that BUILDS a spec; they
 * are never applied while parsing.
 *
 * Changing a list below so that a stored spec stops being valid (removing a
 * ratio, a name or a spacing step) needs a `schemaVersion` bump and a migration
 * step (`src/spec/README.md`). Adding to a list does not.
 */

// ---------------------------------------------------------------------------
// The scales
// ---------------------------------------------------------------------------

/**
 * The spacing scale in px, on the 8px grid with a 4px step for fine detail
 * (brief section 6). One scale for every site: it is stored in the spec so a
 * spec is self-describing, but it must equal this list.
 */
export const SPACING_SCALE = [4, 8, 16, 24, 32, 48, 64, 96] as const;

/**
 * Modular scale ratios the type scale may use: the classic musical ratios from
 * a major second to a perfect fifth. Each size is the one before times the
 * ratio, so a larger ratio means bigger jumps between heading levels.
 */
export const TYPE_SCALE_RATIOS = [1.125, 1.2, 1.25, 1.333, 1.414, 1.5] as const;

/** The usual name of each ratio, for the editor. */
export const TYPE_SCALE_RATIO_NAMES = {
  1.125: "Major second",
  1.2: "Minor third",
  1.25: "Major third",
  1.333: "Perfect fourth",
  1.414: "Augmented fourth",
  1.5: "Perfect fifth",
} as const satisfies Record<(typeof TYPE_SCALE_RATIOS)[number], string>;

/** Body text is never smaller than 16px (brief section 6, WCAG-friendly reading size). */
export const BASE_SIZE_MIN = 16;
/** Largest body size, in px. */
export const BASE_SIZE_MAX = 24;

/** Corner rounding, from square to pill. */
export const RADIUS_STEPS = ["none", "sm", "md", "lg", "full"] as const;
/** Elevation, from flat to deep. */
export const SHADOW_STEPS = ["none", "sm", "md", "lg"] as const;
/** How buttons are drawn. */
export const BUTTON_STYLES = ["solid", "outline", "soft"] as const;
/**
 * How much the site animates: `none` or `subtle` (small fades and slides).
 * Whatever is chosen, the renderer must respect the visitor's
 * `prefers-reduced-motion` setting and turn motion off (WCAG 2.3.3, and 2.2.2
 * for anything that moves on its own).
 */
export const MOTION_STEPS = ["none", "subtle"] as const;
/** Where a font comes from: the curated Google Fonts list, or an upload. */
export const FONT_SOURCES = ["google", "upload"] as const;

/** Longest font family name. */
export const FONT_FAMILY_MAX_LENGTH = 64;

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

/**
 * A font family name as it will appear in CSS and in a Google Fonts address:
 * letters, digits, spaces and hyphens, starting and ending with a letter or
 * digit (`Playfair Display`, `Source Sans 3`, `M PLUS 1p`). Quotes, semicolons,
 * braces, slashes and the like are refused, because the name is written into a
 * stylesheet and a request address and a stored spec must never be able to
 * break out of either. ASCII only for now; allowing more is additive.
 */
const fontFamilySchema = z
  .string()
  .max(FONT_FAMILY_MAX_LENGTH)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9 -]*[A-Za-z0-9])?$/,
    "Use letters, numbers, spaces and hyphens only",
  );

const fontSchema = z
  .strictObject({
    family: fontFamilySchema,
    source: z.enum(FONT_SOURCES),
    file: z
      .strictObject({
        path: z
          .string()
          .max(500)
          // With the company since X.3c; files stored before it have none.
          .regex(
            /^org\/[0-9a-f-]{36}\/(?:company\/[0-9a-f-]{36}\/)?[0-9a-f-]{36}\/[a-z0-9-]+\.woff2$/,
          ),
        url: z.url().max(2048),
        licenceNote: z.string().trim().min(1).max(1000),
      })
      .optional(),
  })
  .superRefine((font, ctx) => {
    if (!font.file) return;
    if (font.source !== "upload") {
      ctx.addIssue({
        code: "custom",
        message: "Only uploaded fonts have files",
        path: ["file"],
      });
      return;
    }
    try {
      const url = new URL(font.file.url);
      if (
        /["'\\\s<>(){};]/.test(font.file.url) ||
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== `/storage/v1/object/public/media/${font.file.path}`
      )
        throw new Error();
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "Invalid font file address",
        path: ["file", "url"],
      });
    }
  });

/** Written out so the inferred type is a plain tuple; the line below keeps it equal to `SPACING_SCALE`. */
type SpacingScale = [4, 8, 16, 24, 32, 48, 64, 96];
SPACING_SCALE satisfies Readonly<SpacingScale>;

const spacingScaleSchema = z.custom<SpacingScale>(
  (value) =>
    Array.isArray(value) &&
    value.length === SPACING_SCALE.length &&
    SPACING_SCALE.every((step, i) => value[i] === step),
  { message: `The spacing scale is fixed: ${SPACING_SCALE.join(", ")}` },
);

const colorsSchema = z.strictObject({
  primary: hexColorSchema,
  secondary: hexColorSchema,
  background: hexColorSchema,
  text: hexColorSchema,
  states: z.strictObject({
    success: hexColorSchema,
    warning: hexColorSchema,
    error: hexColorSchema,
    info: hexColorSchema,
  }),
});

export const tokensSchema = z.strictObject({
  colors: colorsSchema,
  /**
   * A second palette for a site that has a theme switch (P3.13). The renderer
   * writes it as the `dark` theme next to `colors`, and shows the switch only
   * when it is here. A site that is dark only has no `darkColors`: its
   * `colors` are the dark palette.
   */
  darkColors: colorsSchema.optional(),
  fonts: z.strictObject({
    heading: fontSchema,
    body: fontSchema,
  }),
  typeScale: z.strictObject({
    /** Body size in whole px, 16 to 24. Never below 16 (brief section 6). */
    baseSize: z.number().int().min(BASE_SIZE_MIN).max(BASE_SIZE_MAX),
    /** Modular scale ratio: one of `TYPE_SCALE_RATIOS`. */
    ratio: z.literal(TYPE_SCALE_RATIOS),
    /** Use `clamp()` fluid sizing. */
    fluid: z.boolean(),
  }),
  spacing: z.strictObject({
    /** Always `SPACING_SCALE`. */
    scale: spacingScaleSchema,
  }),
  radius: z.enum(RADIUS_STEPS),
  shadows: z.enum(SHADOW_STEPS),
  buttonStyle: z.enum(BUTTON_STYLES),
  /** Animation level; the renderer also honours `prefers-reduced-motion`. */
  motion: z.enum(MOTION_STEPS),
});

export type DesignTokens = z.infer<typeof tokensSchema>;
export type TypeScaleRatio = DesignTokens["typeScale"]["ratio"];
export type RadiusStep = DesignTokens["radius"];
export type ShadowStep = DesignTokens["shadows"];
export type ButtonStyle = DesignTokens["buttonStyle"];
export type MotionStep = DesignTokens["motion"];
export type FontSource = DesignTokens["fonts"]["heading"]["source"];

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (typeof child === "object" && child !== null) deepFreeze(child);
  }
  return Object.freeze(value);
}

/**
 * The tokens of a new site that has no brand input yet: a neutral blue and
 * grey palette on white (every text colour passes AA on the background), Inter
 * for headings and body, a major-third type scale on a 16px body, medium
 * corners, a light shadow, solid buttons and subtle motion.
 *
 * Deeply frozen, so a shared default cannot be changed by accident. Use
 * `createDefaultTokens()` for a copy you may edit. The questionnaire (P3.4)
 * and the templates (P3.5) overwrite parts of this; nothing applies it
 * silently when a spec is parsed.
 */
export const DEFAULT_TOKENS: DesignTokens = deepFreeze({
  colors: {
    primary: "#1d4ed8",
    secondary: "#5f6368",
    background: "#ffffff",
    text: "#202124",
    states: {
      success: "#188038",
      warning: "#b06000",
      error: "#d93025",
      info: "#1967d2",
    },
  },
  fonts: {
    heading: { family: "Inter", source: "google" },
    body: { family: "Inter", source: "google" },
  },
  typeScale: { baseSize: 16, ratio: 1.25, fluid: true },
  spacing: { scale: [...SPACING_SCALE] },
  radius: "md",
  shadows: "sm",
  buttonStyle: "solid",
  motion: "subtle",
} satisfies DesignTokens);

/** A fresh, editable copy of `DEFAULT_TOKENS`. */
export function createDefaultTokens(): DesignTokens {
  return structuredClone(DEFAULT_TOKENS);
}
