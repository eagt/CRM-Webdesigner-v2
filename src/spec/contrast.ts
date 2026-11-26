import { contrastRatio, hexToOklch, oklchToHex, parseHex } from "./color";
import type { DesignTokens } from "./tokens";

/**
 * Contrast checker (brief section 6, "Safeguards", P2.3): WCAG 2.2 AA checks
 * over a whole `design.tokens.colors` block, a function that finds the nearest
 * shade of a colour that reaches a ratio, and a warning API the editor (P4.5)
 * and the publish gate (P11.1) can render. No UI, no state, no input but the
 * colours.
 *
 * The three parts, from low to high:
 *
 * - `adjustShade` changes ONE colour as little as it can (keeping hue and
 *   chroma, moving OKLCH lightness) until it reaches a ratio on a background.
 * - `checkContrast` measures every pair the renderer will use and lists what
 *   fails. It only reports; it never changes its input.
 * - `contrastWarnings` is `checkContrast` plus a sentence and a suggested
 *   shade for each failure. `adjustColors` applies those suggestions to a
 *   copy, for code that wants the system to fix the palette (the questionnaire
 *   mapping, P3.4) rather than ask.
 *
 * All of it builds on `contrastRatio` in `color.ts` (the WCAG 2.2 formula);
 * there is no second copy. Like the palette generator, a colour that is not a
 * 6-digit hex string throws a `RangeError`: validate with `hexColorSchema` or
 * `tokensSchema` at the boundary first. A valid colour never throws.
 *
 * ## The pairs that are checked
 *
 * The page is always light and every colour is used on the `background`
 * token, so each check is one colour on the background. The ratio is
 * symmetric, which also covers the reverse use (the background colour as the
 * label of a solid fill).
 *
 * | Path (under `design.tokens.colors`) | Needs | Criterion | Used for |
 * | ----------------------------------- | ----- | --------- | -------- |
 * | `text`                              | 4.5:1 | 1.4.3     | body text |
 * | `secondary`                         | 4.5:1 | 1.4.3     | muted text |
 * | `primary`                           | 4.5:1 | 1.4.3     | links, outline button text, the label of a solid button (the background colour on a primary fill) |
 * | `primary`                           | 3:1   | 1.4.11    | button borders, focus rings, input outlines, icons |
 * | `states.*` (each of four)           | 4.5:1 | 1.4.3     | messages written in the state colour |
 *
 * The 3:1 check on the primary is implied by the 4.5:1 one, so it only adds
 * information when both fail: a primary under 3:1 is not just a weak link
 * colour, it is close to invisible (a pale yellow on a white page).
 *
 * **Why the label of a solid button is the background colour, not white.** The
 * tokens have no "text on primary" colour, and sections use tokens only. The
 * page is always light, so the lightest token is `background`, and a primary
 * that is dark enough to be text on the page (4.5:1) is by symmetry dark
 * enough to carry the background colour as its label. A primary that is too
 * light for that fails the primary check anyway, whatever label it were given,
 * because it would also be an unreadable link.
 *
 * **Large text (3:1) is not used.** The type scale starts at a 16px body and
 * sections would need to know which text is large and bold enough; one
 * strict rule is simpler and safer. `CONTRAST_REQUIREMENTS.largeText` is there
 * for callers that measure one pair themselves.
 *
 * ## Pass and fail
 *
 * A pair passes when its measured ratio is at least the requirement, on the
 * unrounded ratio (4.499 fails 4.5, as WCAG says). Ratios shown to people are
 * floored to two decimals so a failing pair never reads "4.50:1 needs 4.5:1".
 */

export { contrastRatio };

/** The ratios WCAG 2.2 AA asks for. */
export const CONTRAST_REQUIREMENTS = {
  /** 1.4.3 Contrast (Minimum): text under 24px, or under 19px when bold. */
  text: 4.5,
  /** 1.4.3 for large text. Not used by `checkContrast`; see "Large text". */
  largeText: 3,
  /** 1.4.11 Non-text Contrast: borders, focus rings, icons, input outlines. */
  nonText: 3,
} as const;

/** The WCAG 2.2 success criteria a finding can refer to. */
export const WCAG_CRITERIA = {
  "1.4.3": "Contrast (Minimum)",
  "1.4.11": "Non-text Contrast",
} as const;

export type WcagCriterion = keyof typeof WCAG_CRITERIA;

/** The colours block of the design tokens (what the checker reads). */
export type ColorsInput = DesignTokens["colors"];

type StateName = keyof ColorsInput["states"];

/** Every colour in the block, by dotted key under `colors`. */
type ColorKey =
  | "text"
  | "secondary"
  | "primary"
  | "states.success"
  | "states.warning"
  | "states.error"
  | "states.info";

/** The prefix of every finding path: where the colours sit in a site spec. */
const PATH_PREFIX = "design.tokens.colors.";

interface Check {
  /** Stable code of the finding. Never renamed: callers switch on it. */
  readonly code: string;
  readonly key: ColorKey;
  readonly required: number;
  readonly criterion: WcagCriterion;
  /** Said as "<label> needs ...": what the colour is used for. */
  readonly usage: string;
  /** What the colour is called in a sentence. */
  readonly name: string;
}

/** The checks, in the order findings are listed. See "The pairs that are checked". */
const CHECKS: readonly Check[] = [
  {
    code: "text-on-background",
    key: "text",
    required: CONTRAST_REQUIREMENTS.text,
    criterion: "1.4.3",
    usage: "body text",
    name: "Text colour",
  },
  {
    code: "secondary-on-background",
    key: "secondary",
    required: CONTRAST_REQUIREMENTS.text,
    criterion: "1.4.3",
    usage: "muted text",
    name: "Secondary colour",
  },
  {
    code: "primary-text-on-background",
    key: "primary",
    required: CONTRAST_REQUIREMENTS.text,
    criterion: "1.4.3",
    usage: "links, outline button text and the label of a solid button",
    name: "Primary colour",
  },
  {
    code: "primary-graphic-on-background",
    key: "primary",
    required: CONTRAST_REQUIREMENTS.nonText,
    criterion: "1.4.11",
    usage: "button borders, focus rings, input outlines and icons",
    name: "Primary colour",
  },
  ...(["success", "warning", "error", "info"] as const).map((state): Check => ({
    code: `${state}-on-background`,
    key: `states.${state}`,
    required: CONTRAST_REQUIREMENTS.text,
    criterion: "1.4.3",
    usage: `${state} messages`,
    name: `${state[0].toUpperCase()}${state.slice(1)} colour`,
  })),
];

/** The codes `checkContrast` can report, in report order. */
export const CONTRAST_CODES = CHECKS.map((check) => check.code);

function read(colors: ColorsInput, key: ColorKey): string {
  if (key.startsWith("states.")) {
    return colors.states[key.slice("states.".length) as StateName];
  }
  return colors[key as "text" | "secondary" | "primary"];
}

function write(colors: ColorsInput, key: ColorKey, value: string): void {
  if (key.startsWith("states.")) {
    colors.states[key.slice("states.".length) as StateName] = value;
  } else {
    colors[key as "text" | "secondary" | "primary"] = value;
  }
}

/** A ratio as shown to people: floored to two decimals, so it never rounds up into a pass. */
function shown(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2);
}

// ---------------------------------------------------------------------------
// Adjusting one shade
// ---------------------------------------------------------------------------

/** Resolution of the search: OKLCH lightness moves in steps of this size. */
const LIGHTNESS_STEP = 0.0025;

/** What `adjustShade` did. */
export interface ShadeAdjustment {
  /**
   * `unchanged`: the colour already reached the ratio.
   * `adjusted`: `hex` is a nearby shade that reaches it.
   * `unreachable`: no shade of this hue can reach it on this background;
   * `hex` is the colour as given.
   */
  readonly status: "unchanged" | "adjusted" | "unreachable";
  /** The shade to use, lower-case `#rrggbb`. */
  readonly hex: string;
  /** The ratio `hex` has on the background. */
  readonly ratio: number;
  /** The ratio that was asked for. */
  readonly required: number;
}

/**
 * The shade of `hex` closest to it that has at least `required` contrast on
 * `against`.
 *
 * It keeps the hue and chroma and moves only OKLCH lightness (a colour that
 * does not exist at the new lightness loses chroma, never hue; see
 * `oklchToHex`), in steps of 0.0025, darker or lighter, whichever reaches the
 * ratio with the smaller move (darker on a tie). The ratio is measured on the
 * stored hex, so rounding cannot lower it under `required`. The first shade
 * that passes is returned, so it is the smallest change at that resolution.
 *
 * Deterministic and pure. It never throws for valid colours; it throws a
 * `RangeError` for a colour that is not a 6-digit hex string or a `required`
 * that is not a finite number. When no shade can reach the ratio (the
 * background is mid-tone and 7:1 is wanted, or `required` is over 21) the
 * result has status `unreachable` and the colour is left as given.
 */
export function adjustShade(
  hex: string,
  against: string,
  required: number,
): ShadeAdjustment {
  parseHex(hex);
  parseHex(against);
  if (typeof required !== "number" || !Number.isFinite(required)) {
    throw new RangeError(
      `required must be a finite number: ${String(required)}`,
    );
  }

  const current = hex.toLowerCase();
  const ratio = contrastRatio(current, against);
  if (ratio >= required) {
    return { status: "unchanged", hex: current, ratio, required };
  }

  const start = hexToOklch(current);
  let best: { hex: string; steps: number } | null = null;

  // Darker first, so that on a tie the darker shade wins (strict `<` below).
  for (const direction of [-1, 1] as const) {
    const extreme = direction < 0 ? "#000000" : "#ffffff";
    // The extreme of a direction is its best case: if it falls short, skip it.
    if (contrastRatio(extreme, against) < required) continue;

    const limit = Math.ceil(
      (direction < 0 ? start.l : 1 - start.l) / LIGHTNESS_STEP,
    );
    let found = extreme; // reached when the walk gets to black or white
    let steps = limit;
    for (let step = 1; step < limit; step++) {
      const candidate = oklchToHex({
        l: start.l + direction * step * LIGHTNESS_STEP,
        c: start.c,
        h: start.h,
      });
      if (contrastRatio(candidate, against) >= required) {
        found = candidate;
        steps = step;
        break;
      }
    }
    if (best === null || steps < best.steps) best = { hex: found, steps };
  }

  if (best === null) {
    return { status: "unreachable", hex: current, ratio, required };
  }
  return {
    status: "adjusted",
    hex: best.hex,
    ratio: contrastRatio(best.hex, against),
    required,
  };
}

// ---------------------------------------------------------------------------
// Checking a colours block
// ---------------------------------------------------------------------------

/** One pair that fails its requirement. */
export interface ContrastFinding {
  /** Stable code, one of `CONTRAST_CODES`. */
  readonly code: string;
  /** Where the failing colour is, such as `design.tokens.colors.primary`. */
  readonly path: string;
  /** The colour that is read on the background (lower-case hex). */
  readonly foreground: string;
  /** The background colour it is read on (lower-case hex). */
  readonly background: string;
  /** The measured WCAG 2.2 ratio, not rounded. */
  readonly ratio: number;
  /** The ratio that was needed. `ratio` is below it. */
  readonly required: number;
  /** The success criterion the requirement comes from. */
  readonly criterion: WcagCriterion;
  /** What the colour is used for. */
  readonly usage: string;
}

/** The result of `checkContrast`. */
export interface ContrastReport {
  /** True when no pair failed (`findings` is empty). */
  readonly passes: boolean;
  /** Every failing pair, in the order of `CONTRAST_CODES`. */
  readonly findings: readonly ContrastFinding[];
  /** How many pairs were measured. */
  readonly checked: number;
}

/**
 * Measure every pair of "The pairs that are checked" and list the failures.
 * Pure: it reads `colors` and returns new objects; the input is never
 * changed. Throws a `RangeError` for a colour that is not a 6-digit hex.
 */
export function checkContrast(colors: ColorsInput): ContrastReport {
  const background = colors.background.toLowerCase();
  parseHex(background);

  const findings: ContrastFinding[] = [];
  for (const check of CHECKS) {
    const foreground = read(colors, check.key).toLowerCase();
    const ratio = contrastRatio(foreground, background);
    if (ratio >= check.required) continue;
    findings.push({
      code: check.code,
      path: PATH_PREFIX + check.key,
      foreground,
      background,
      ratio,
      required: check.required,
      criterion: check.criterion,
      usage: check.usage,
    });
  }
  return {
    passes: findings.length === 0,
    findings,
    checked: CHECKS.length,
  };
}

// ---------------------------------------------------------------------------
// Warnings
// ---------------------------------------------------------------------------

/** A finding written for people, with a shade that would fix it. */
export interface ContrastWarning extends ContrastFinding {
  /** One sentence for a person, plain English. */
  readonly message: string;
  /**
   * A shade of the same colour that fixes this and every other warning on the
   * same path (it is found for the strictest requirement on that path).
   *
   * There is always one: 4.5:1 can be reached on any background, because
   * black or white has at least 4.58:1 on every colour (the worst case is a
   * background of relative luminance 0.179, where both give 4.58:1). Only a
   * higher ratio than this checker asks for can be out of reach; see
   * `adjustShade`.
   */
  readonly suggestion: { readonly hex: string; readonly ratio: number };
}

/** The strictest requirement that failed on each path. */
function strictestByPath(
  findings: readonly ContrastFinding[],
): Map<string, number> {
  const strictest = new Map<string, number>();
  for (const finding of findings) {
    strictest.set(
      finding.path,
      Math.max(strictest.get(finding.path) ?? 0, finding.required),
    );
  }
  return strictest;
}

/**
 * The warning API: `checkContrast` with a message and a suggested shade for
 * each failing pair. It is a list to render, not a gate: the editor shows it
 * beside the colour fields, and the publish gate decides what blocks. Empty
 * when everything passes. Never changes `colors`.
 *
 * Several warnings can share a `path` (a primary that fails 4.5:1 for text
 * can fail 3:1 for borders as well). They share one `suggestion`, so applying
 * any of them fixes all.
 */
export function contrastWarnings(colors: ColorsInput): ContrastWarning[] {
  const { findings } = checkContrast(colors);
  const needed = strictestByPath(findings);

  return findings.map((finding) => {
    const adjustment = adjustShade(
      finding.foreground,
      finding.background,
      needed.get(finding.path) ?? finding.required,
    );
    const suggestion = { hex: adjustment.hex, ratio: adjustment.ratio };
    const check = CHECKS.find((candidate) => candidate.code === finding.code);
    const name = check?.name ?? "Colour";
    const message =
      `${name} ${finding.foreground} has ${shown(finding.ratio)}:1 contrast on ` +
      `the page background ${finding.background}; ${finding.usage} need at least ` +
      `${finding.required}:1 (WCAG ${finding.criterion} ${WCAG_CRITERIA[finding.criterion]}).` +
      ` Use ${suggestion.hex} (${shown(suggestion.ratio)}:1) instead.`;
    return { ...finding, message, suggestion };
  });
}

// ---------------------------------------------------------------------------
// Applying the suggestions
// ---------------------------------------------------------------------------

/** One colour `adjustColors` changed. */
export interface ColorAdjustment {
  readonly path: string;
  readonly from: string;
  readonly to: string;
  /** The ratio `to` has on the background. */
  readonly ratio: number;
}

/** The result of `adjustColors`. */
export interface AdjustedColors {
  /** A fresh colours block, with the failing colours replaced by their suggestions. */
  readonly colors: ColorsInput;
  /** What was changed. Empty when everything already passed. */
  readonly adjustments: readonly ColorAdjustment[];
}

/**
 * "The system adjusts the shade" (brief, Safeguards): returns a copy of
 * `colors` in which every colour that fails is replaced by the nearest shade
 * that passes. The background is the fixed reference and is never changed, and
 * a colour that passes is never touched. `colors` itself is never mutated.
 *
 * Meant for code that builds a palette without a person to ask, such as the
 * questionnaire mapping (P3.4: `adjustColors(generatePalette(brand)).colors`).
 * Where a person is choosing, show `contrastWarnings` and let them decide.
 * The result always passes `checkContrast` (see `ContrastWarning.suggestion`).
 */
export function adjustColors(colors: ColorsInput): AdjustedColors {
  const copy: ColorsInput = structuredClone(colors);
  const warnings = contrastWarnings(colors);
  const adjustments: ColorAdjustment[] = [];

  for (const warning of warnings) {
    if (adjustments.some((done) => done.path === warning.path)) {
      continue; // a path with several warnings is fixed once
    }
    const key = warning.path.slice(PATH_PREFIX.length);
    write(copy, key as ColorKey, warning.suggestion.hex);
    adjustments.push({
      path: warning.path,
      from: warning.foreground,
      to: warning.suggestion.hex,
      ratio: warning.suggestion.ratio,
    });
  }

  return { colors: copy, adjustments };
}
