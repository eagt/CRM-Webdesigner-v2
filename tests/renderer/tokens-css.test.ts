import { describe, expect, it } from "vitest";
import {
  BASE_SIZE_MAX,
  BASE_SIZE_MIN,
  BREAKPOINTS,
  BUTTON_STYLES,
  DEFAULT_TOKENS,
  MOTION_STEPS,
  OPTIONAL_BREAKPOINTS,
  RADIUS_STEPS,
  SHADOW_STEPS,
  TYPE_SCALE_RATIOS,
  breakpointQuery,
  createDefaultTokens,
  generatePalette,
  tokensSchema,
  type DesignTokens,
} from "@/spec";
import {
  FLUID_MAX_VIEWPORT,
  FLUID_MIN_VIEWPORT,
  MOTION_VALUES,
  RADIUS_VALUES,
  SHADOW_VALUES,
  TYPE_STEPS,
  tokensToCss,
  tokensToCssVariables,
  typeScaleSteps,
  typeStepValue,
} from "@/renderer";
import { validFixtureNames, validFixture } from "../spec/fixtures";
import { siteSpecSchema } from "@/spec";

// P2.4: design tokens -> CSS custom properties, fluid type, breakpoints.

const tokens = (patch: (t: DesignTokens) => void = () => {}): DesignTokens => {
  const t = createDefaultTokens();
  patch(t);
  return t;
};

const withType = (
  baseSize: number,
  ratio: DesignTokens["typeScale"]["ratio"],
  fluid: boolean,
) => tokens((t) => void (t.typeScale = { baseSize, ratio, fluid }));

/** Reads a number out of `1.25rem` or `0` (px = rem * 16). */
const px = (length: string): number =>
  length === "0" ? 0 : parseFloat(length) * 16;

/**
 * Evaluates `clamp(MIN, A + Bvw, MAX)` or a plain length at a viewport width,
 * in px. Written from the CSS spec, not from the builder.
 */
function evaluate(value: string, viewport: number): number {
  const m = value.match(
    /^clamp\(([\d.]+rem), ([\d.]+rem) \+ ([\d.]+)vw, ([\d.]+rem)\)$/,
  );
  if (!m) {
    expect(value).toMatch(/^[\d.]+rem$/);
    return px(value);
  }
  const [, min, intercept, vw, max] = m;
  const preferred = px(intercept) + (parseFloat(vw) / 100) * viewport;
  return Math.min(Math.max(preferred, px(min)), px(max));
}

const stepVar = (t: DesignTokens, name: string) =>
  tokensToCssVariables(t)[`--text-${name}`];

describe("tokensToCssVariables: every token becomes a custom property", () => {
  const vars = tokensToCssVariables(DEFAULT_TOKENS);

  it("colours", () => {
    expect(vars).toMatchObject({
      "--color-primary": "#1d4ed8",
      "--color-secondary": "#5f6368",
      "--color-background": "#ffffff",
      "--color-text": "#202124",
      "--color-success": "#188038",
      "--color-warning": "#b06000",
      "--color-error": "#d93025",
      "--color-info": "#1967d2",
    });
  });

  it("writes colours in lower case", () => {
    const upper = tokens((t) => void (t.colors.primary = "#ABCDEF"));
    expect(tokensToCssVariables(upper)["--color-primary"]).toBe("#abcdef");
  });

  it("fonts: quoted family, then the fallback of its category (P2.5)", () => {
    // Changed in P2.5: a listed serif family (Playfair Display) now falls back
    // to Georgia instead of the sans stack; an upload keeps the sans stack.
    const t = tokens((x) => {
      x.fonts.heading = { family: "Playfair Display", source: "google" };
      x.fonts.body = { family: "Source Sans 3", source: "upload" };
    });
    const v = tokensToCssVariables(t);
    expect(v["--font-heading"]).toBe(
      '"Playfair Display", Georgia, "Times New Roman", serif',
    );
    expect(v["--font-body"]).toBe('"Source Sans 3", system-ui, sans-serif');
  });

  it("fonts: the fallback follows the category, not the slot or the name", () => {
    const stack = (family: string, source: "google" | "upload") =>
      tokensToCssVariables(
        tokens((x) => void (x.fonts.body = { family, source })),
      )["--font-body"];
    // Listed sans and serif families.
    expect(stack("Inter", "google")).toBe('"Inter", system-ui, sans-serif');
    expect(stack("Lora", "google")).toBe(
      '"Lora", Georgia, "Times New Roman", serif',
    );
    // The same name as an upload is not looked up: no category, so sans.
    expect(stack("Lora", "upload")).toBe('"Lora", system-ui, sans-serif');
    // A Google family that is not listed is not looked up either.
    expect(stack("Some Other Font", "google")).toBe(
      '"Some Other Font", system-ui, sans-serif',
    );
  });

  it("spacing: every step of the scale, in rem", () => {
    const expected = {
      4: "0.25rem",
      8: "0.5rem",
      16: "1rem",
      24: "1.5rem",
      32: "2rem",
      48: "3rem",
      64: "4rem",
      96: "6rem",
    };
    for (const [step, rem] of Object.entries(expected)) {
      expect(vars[`--space-${step}`]).toBe(rem);
    }
    expect(
      Object.keys(vars).filter((k) => k.startsWith("--space-")),
    ).toHaveLength(8);
  });

  it("radius: each step maps to a control and a surface value", () => {
    expect(RADIUS_VALUES.none).toEqual({ control: "0", surface: "0" });
    for (const step of RADIUS_STEPS) {
      const v = tokensToCssVariables(tokens((t) => void (t.radius = step)));
      expect(v["--radius-control"]).toBe(RADIUS_VALUES[step].control);
      expect(v["--radius-surface"]).toBe(RADIUS_VALUES[step].surface);
    }
    expect(vars["--radius-control"]).toBe("0.5rem");
    expect(vars["--radius-surface"]).toBe("1rem");
  });

  it("radius grows from none to lg, and full keeps cards from becoming pills", () => {
    const rem = (s: string) => (s.endsWith("px") ? Infinity : px(s));
    const control = (["none", "sm", "md", "lg", "full"] as const).map((s) =>
      rem(RADIUS_VALUES[s].control),
    );
    expect(control).toEqual([...control].sort((a, b) => a - b));
    expect(RADIUS_VALUES.full.control).toBe("9999px");
    expect(RADIUS_VALUES.full.surface).not.toBe("9999px");
  });

  it("shadows: each step maps to a resting and a raised shadow", () => {
    for (const step of SHADOW_STEPS) {
      const v = tokensToCssVariables(tokens((t) => void (t.shadows = step)));
      expect(v["--shadow-surface"]).toBe(SHADOW_VALUES[step].surface);
      expect(v["--shadow-raised"]).toBe(SHADOW_VALUES[step].raised);
    }
    expect(SHADOW_VALUES.none).toEqual({ surface: "none", raised: "none" });
    // The raised shadow of a step is the resting shadow of the next one.
    expect(SHADOW_VALUES.sm.raised).toBe(SHADOW_VALUES.md.surface);
    expect(SHADOW_VALUES.md.raised).toBe(SHADOW_VALUES.lg.surface);
  });

  it("button style: three variables per style, tokens only", () => {
    const get = (style: (typeof BUTTON_STYLES)[number]) =>
      tokensToCssVariables(tokens((t) => void (t.buttonStyle = style)));
    expect(get("solid")).toMatchObject({
      "--button-bg": "var(--color-primary)",
      "--button-fg": "var(--color-background)",
      "--button-border": "var(--color-primary)",
    });
    expect(get("outline")).toMatchObject({
      "--button-bg": "transparent",
      "--button-fg": "var(--color-primary)",
      "--button-border": "var(--color-primary)",
    });
    const soft = get("soft");
    expect(soft["--button-bg"]).toBe(
      "color-mix(in srgb, var(--color-primary) 8%, var(--color-background))",
    );
    expect(soft["--button-fg"]).toBe("var(--color-text)");
    expect(soft["--button-border"]).toBe("transparent");
  });

  it("motion: duration and distance per step", () => {
    expect(MOTION_VALUES.none).toEqual({ duration: "0ms", distance: "0" });
    expect(MOTION_VALUES.subtle).toEqual({
      duration: "200ms",
      distance: "0.5rem",
    });
    for (const step of MOTION_STEPS) {
      const v = tokensToCssVariables(tokens((t) => void (t.motion = step)));
      expect(v["--motion-duration"]).toBe(MOTION_VALUES[step].duration);
      expect(v["--motion-distance"]).toBe(MOTION_VALUES[step].distance);
    }
    expect(vars["--motion-easing"]).toMatch(/^cubic-bezier\(/);
  });

  it("line heights", () => {
    expect(vars["--leading-body"]).toBe("1.5");
    expect(vars["--leading-tight"]).toBe("1.2");
  });

  it("has exactly the documented names, in a fixed order", () => {
    expect(Object.keys(vars)).toEqual([
      "--color-primary",
      "--color-secondary",
      "--color-background",
      "--color-text",
      "--color-success",
      "--color-warning",
      "--color-error",
      "--color-info",
      "--font-heading",
      "--font-body",
      "--text-sm",
      "--text-base",
      "--text-lg",
      "--text-xl",
      "--text-2xl",
      "--text-3xl",
      "--text-4xl",
      "--leading-body",
      "--leading-tight",
      "--space-4",
      "--space-8",
      "--space-16",
      "--space-24",
      "--space-32",
      "--space-48",
      "--space-64",
      "--space-96",
      "--radius-control",
      "--radius-surface",
      "--shadow-surface",
      "--shadow-raised",
      "--button-bg",
      "--button-fg",
      "--button-border",
      "--motion-duration",
      "--motion-distance",
      "--motion-easing",
    ]);
  });
});

describe("type scale: reference numbers worked out by hand", () => {
  // base 16, ratio 1.25 (major third). Sizes in px:
  //   sm 16/1.25 = 12.8 -> floored to 14; base 16; lg 20; xl 25; 2xl 31.25;
  //   3xl 39.0625; 4xl 48.828125.
  // Fluid steps start at half their distance above 16 on a 320px screen:
  //   lg 18; xl 20.5; 2xl 23.625; 3xl 27.53; 4xl 32.41 (32.415).
  it("steps for 16px at 1.25", () => {
    const steps = typeScaleSteps({ baseSize: 16, ratio: 1.25, fluid: true });
    expect(steps.map((s) => s.name)).toEqual([
      "sm",
      "base",
      "lg",
      "xl",
      "2xl",
      "3xl",
      "4xl",
    ]);
    expect(steps.map((s) => s.maxPx)).toEqual([
      14, 16, 20, 25, 31.25, 39.06, 48.83,
    ]);
    expect(steps.map((s) => s.minPx.toFixed(1))).toEqual([
      "14.0",
      "16.0",
      "18.0",
      "20.5",
      "23.6",
      "27.5",
      "32.4",
    ]);
    expect(steps[2].minPx).toBe(18);
    expect(steps[3].minPx).toBe(20.5);
    expect(steps[4].minPx).toBe(23.63);
    expect(steps.map((s) => s.fluid)).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it("writes the first fluid step as a clamp between 18px and 20px", () => {
    // Line through (320, 18) and (1280, 20): slope 2/960 px per px = 0.2083vw,
    // intercept 18 - 320 * 2/960 = 17.3333px = 1.0833rem.
    expect(stepVar(DEFAULT_TOKENS, "lg")).toBe(
      "clamp(1.125rem, 1.0833rem + 0.2083vw, 1.25rem)",
    );
    expect(stepVar(DEFAULT_TOKENS, "base")).toBe("1rem");
    expect(stepVar(DEFAULT_TOKENS, "sm")).toBe("0.875rem");
  });

  it("scales for 18px at 1.2: 18, 21.6, 25.92, 31.1, 37.32, 44.79, 53.75", () => {
    const steps = typeScaleSteps({ baseSize: 18, ratio: 1.2, fluid: false });
    expect(steps.map((s) => s.maxPx)).toEqual([
      15, 18, 21.6, 25.92, 31.1, 37.32, 44.79,
    ]);
    // 18 / 1.2 = 15 is above the 14px floor, so it is kept; 18 * 1.2^5 = 44.79.
  });

  it("floors the small step at 14px for every ratio and base", () => {
    for (const ratio of TYPE_SCALE_RATIOS) {
      for (let base = BASE_SIZE_MIN; base <= BASE_SIZE_MAX; base++) {
        const [sm, body] = typeScaleSteps({
          baseSize: base,
          ratio,
          fluid: true,
        });
        expect(sm.maxPx).toBeGreaterThanOrEqual(14);
        expect(sm.maxPx).toBeLessThan(body.maxPx);
      }
    }
  });

  it("is never fluid below the body size", () => {
    const steps = typeScaleSteps({ baseSize: 20, ratio: 1.5, fluid: true });
    expect(steps[0].fluid).toBe(false);
    expect(steps[1]).toMatchObject({
      name: "base",
      minPx: 20,
      maxPx: 20,
      fluid: false,
    });
  });
});

describe("body text is never under 16px", () => {
  it("at any viewport from 280px to 3000px, for every base, ratio and fluid setting", () => {
    for (const ratio of TYPE_SCALE_RATIOS) {
      for (let base = BASE_SIZE_MIN; base <= BASE_SIZE_MAX; base++) {
        for (const fluid of [true, false]) {
          const value = stepVar(withType(base, ratio, fluid), "base");
          for (const viewport of [280, 320, 360, 390, 430, 640, 1280, 3000]) {
            expect(evaluate(value, viewport)).toBe(base);
            expect(evaluate(value, viewport)).toBeGreaterThanOrEqual(16);
          }
        }
      }
    }
  });

  it("is applied to the body by the stylesheet", () => {
    const css = tokensToCss(DEFAULT_TOKENS);
    expect(css).toMatch(/body \{[^}]*font-size: var\(--text-base\);/);
    expect(css).toMatch(/body \{[^}]*font-family: var\(--font-body\);/);
    expect(css).toMatch(/body \{[^}]*line-height: var\(--leading-body\);/);
  });

  it("the schema refuses a body under 16px, so the builder refuses it too", () => {
    const small = tokens((t) => void (t.typeScale.baseSize = 15));
    expect(tokensSchema.safeParse(small).success).toBe(false);
    expect(() => tokensToCss(small)).toThrow(RangeError);
  });
});

describe("fluid type: clamp() is well-formed and monotonic", () => {
  const widths = Array.from({ length: 2400 / 10 + 1 }, (_, i) => 200 + i * 10);

  for (const ratio of TYPE_SCALE_RATIOS) {
    for (const base of [BASE_SIZE_MIN, 18, BASE_SIZE_MAX]) {
      it(`base ${base} ratio ${ratio}`, () => {
        const t = withType(base, ratio, true);
        const steps = typeScaleSteps(t.typeScale);
        for (const step of steps) {
          const value = stepVar(t, step.name);
          if (!step.fluid) {
            expect(value).toMatch(/^[\d.]+rem$/);
            continue;
          }
          expect(value).toMatch(
            /^clamp\([\d.]+rem, [\d.]+rem \+ [\d.]+vw, [\d.]+rem\)$/,
          );
          const sizes = widths.map((w) => evaluate(value, w));
          // Non-decreasing with the viewport.
          for (let i = 1; i < sizes.length; i++) {
            expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]);
          }
          // Held at the bounds outside the range, within rounding of the bounds at its ends.
          const tolerance = 0.05;
          expect(evaluate(value, 200)).toBeCloseTo(step.minPx, 1);
          expect(evaluate(value, FLUID_MIN_VIEWPORT)).toBeGreaterThanOrEqual(
            step.minPx - tolerance,
          );
          expect(evaluate(value, FLUID_MIN_VIEWPORT)).toBeLessThanOrEqual(
            step.minPx + tolerance,
          );
          expect(evaluate(value, FLUID_MAX_VIEWPORT)).toBeGreaterThanOrEqual(
            step.maxPx - tolerance,
          );
          expect(evaluate(value, FLUID_MAX_VIEWPORT)).toBeLessThanOrEqual(
            step.maxPx + tolerance,
          );
          expect(evaluate(value, 2600)).toBeCloseTo(step.maxPx, 1);
          // Straight line in between: the midpoint is halfway.
          const mid = (FLUID_MIN_VIEWPORT + FLUID_MAX_VIEWPORT) / 2;
          expect(evaluate(value, mid)).toBeCloseTo(
            (step.minPx + step.maxPx) / 2,
            1,
          );
          // Min below max, and the min is above the body size.
          expect(step.minPx).toBeLessThan(step.maxPx);
          expect(step.minPx).toBeGreaterThanOrEqual(base);
        }
      });
    }
  }

  it("a step never shrinks below the step under it, at any viewport", () => {
    for (const ratio of TYPE_SCALE_RATIOS) {
      const t = withType(16, ratio, true);
      const names = TYPE_STEPS.map((s) => s.name);
      for (const w of widths) {
        const sizes = names.map((n) => evaluate(stepVar(t, n), w));
        for (let i = 1; i < sizes.length; i++) {
          expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]);
        }
      }
    }
  });

  it("uses rem so a visitor's font size still scales it", () => {
    for (const value of Object.entries(tokensToCssVariables(DEFAULT_TOKENS))
      .filter(([k]) => k.startsWith("--text-"))
      .map(([, v]) => v)) {
      expect(value).not.toMatch(/\d(px)\b/);
    }
  });

  it("typeStepValue of a fixed step is a plain length", () => {
    expect(
      typeStepValue({ name: "lg", minPx: 20, maxPx: 20, fluid: false }),
    ).toBe("1.25rem");
  });
});

describe("fluid: false gives fixed sizes", () => {
  it("one rem length per step, the full-size scale", () => {
    const v = tokensToCssVariables(withType(16, 1.25, false));
    expect(v["--text-sm"]).toBe("0.875rem");
    expect(v["--text-base"]).toBe("1rem");
    expect(v["--text-lg"]).toBe("1.25rem");
    expect(v["--text-xl"]).toBe("1.5625rem");
    expect(v["--text-2xl"]).toBe("1.9531rem");
    expect(v["--text-3xl"]).toBe("2.4413rem");
    expect(v["--text-4xl"]).toBe("3.0519rem");
    expect(Object.values(v).join(" ")).not.toContain("clamp(");
  });

  it("does not change anything but the type steps", () => {
    const fluid = tokensToCssVariables(withType(16, 1.25, true));
    const fixed = tokensToCssVariables(withType(16, 1.25, false));
    const same = (k: string) => !/^--text-(lg|xl|2xl|3xl|4xl)$/.test(k);
    expect(Object.keys(fixed)).toEqual(Object.keys(fluid));
    for (const k of Object.keys(fixed).filter(same))
      expect(fixed[k]).toBe(fluid[k]);
  });
});

describe("breakpoints", () => {
  it("are 640, 768, 1024, 1280 and 1536, plus the optional 480", () => {
    expect(BREAKPOINTS).toEqual({
      sm: 640,
      md: 768,
      lg: 1024,
      xl: 1280,
      "2xl": 1536,
    });
    expect(OPTIONAL_BREAKPOINTS).toEqual({ xs: 480 });
  });

  it("every one is a mobile-first min-width query", () => {
    expect(breakpointQuery("xs")).toBe("(min-width: 480px)");
    expect(breakpointQuery("sm")).toBe("(min-width: 640px)");
    expect(breakpointQuery("md")).toBe("(min-width: 768px)");
    expect(breakpointQuery("lg")).toBe("(min-width: 1024px)");
    expect(breakpointQuery("xl")).toBe("(min-width: 1280px)");
    expect(breakpointQuery("2xl")).toBe("(min-width: 1536px)");
    for (const name of ["xs", "sm", "md", "lg", "xl", "2xl"] as const) {
      expect(breakpointQuery(name)).not.toContain("max-width");
    }
  });

  it("are in ascending order, with the optional one below the first", () => {
    const values = Object.values(BREAKPOINTS);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(OPTIONAL_BREAKPOINTS.xs).toBeLessThan(BREAKPOINTS.sm);
  });

  it("the fluid range runs from 320px to the xl breakpoint", () => {
    expect(FLUID_MIN_VIEWPORT).toBe(320);
    expect(FLUID_MAX_VIEWPORT).toBe(BREAKPOINTS.xl);
  });
});

describe("prefers-reduced-motion", () => {
  const reduced = (css: string) => {
    const start = css.indexOf("@media (prefers-reduced-motion: reduce) {");
    expect(start).toBeGreaterThan(-1);
    return css.slice(start);
  };

  for (const motion of MOTION_STEPS) {
    it(`is written for motion: ${motion}`, () => {
      const css = tokensToCss(tokens((t) => void (t.motion = motion)));
      const block = reduced(css);
      expect(block).toContain("--motion-duration: 0ms;");
      expect(block).toContain("--motion-distance: 0;");
      expect(block).toContain("animation-duration: 0.01ms !important;");
      expect(block).toContain("animation-iteration-count: 1 !important;");
      expect(block).toContain("transition-duration: 0.01ms !important;");
      expect(block).toContain("scroll-behavior: auto !important;");
    });
  }

  it("comes after :root, so it wins, and is the only !important in the file", () => {
    const css = tokensToCss(DEFAULT_TOKENS);
    expect(css.indexOf(":root")).toBeLessThan(
      css.indexOf("prefers-reduced-motion"),
    );
    const before = css.slice(0, css.indexOf("@media"));
    expect(before).not.toContain("!important");
  });

  it("subtle motion has a duration outside the query and none has zero", () => {
    expect(
      tokensToCssVariables(tokens((t) => void (t.motion = "subtle")))[
        "--motion-duration"
      ],
    ).toBe("200ms");
    expect(
      tokensToCssVariables(tokens((t) => void (t.motion = "none")))[
        "--motion-duration"
      ],
    ).toBe("0ms");
  });
});

describe("the stylesheet", () => {
  const css = tokensToCss(DEFAULT_TOKENS);

  it("is plain static CSS: no import, no url(), no script-ish content, no remote address", () => {
    expect(css).not.toMatch(
      /@import|url\(|<|expression\(|javascript:|https?:|\/\/[a-z]/i,
    );
  });

  it("has balanced braces and every declaration ends in a semicolon", () => {
    expect(css.split("{").length).toBe(css.split("}").length);
    for (const line of css.split("\n")) {
      if (/^\s+--[\w-]+:/.test(line)) expect(line).toMatch(/;$/);
    }
  });

  it("declares every variable once", () => {
    const names = [...css.matchAll(/^\s{2}(--[\w-]+):/gm)].map((m) => m[1]);
    expect(names).toEqual(Object.keys(tokensToCssVariables(DEFAULT_TOKENS)));
  });

  it("is deterministic: same tokens, same bytes", () => {
    expect(tokensToCss(createDefaultTokens())).toBe(css);
    expect(tokensToCss(DEFAULT_TOKENS)).toBe(css);
  });

  it("matches the pinned output for the default tokens", () => {
    expect(css).toMatchSnapshot();
  });
});

describe("hostile input cannot break out of the CSS", () => {
  const hostileFonts = [
    'Inter"; } body { display: none } /*',
    "Inter; color: red",
    "Inter}",
    "Inter{",
    "Inter\\",
    "Inter'",
    "url(https://evil.test/x.css)",
    "Inter\nbody{}",
    "Inter</style><script>alert(1)</script>",
    "Inter/* x */",
    "-- evil",
    " Inter",
    "Inter ",
    "",
    "a".repeat(65),
    "İnter",
  ];
  for (const family of hostileFonts) {
    it(`refuses the font ${JSON.stringify(family).slice(0, 40)}`, () => {
      const t = tokens((x) => void (x.fonts.body.family = family));
      expect(tokensSchema.safeParse(t).success).toBe(false);
      expect(() => tokensToCss(t)).toThrow(RangeError);
      expect(() => tokensToCssVariables(t)).toThrow(
        /tokens\.fonts\.body\.family/,
      );
    });
  }

  const hostileColours = [
    "red",
    "#fff",
    "#12345",
    "#1234567",
    "#gggggg",
    "#fff; background: url(x)",
    "#ffffff}",
    "rgb(0,0,0)",
    "var(--x)",
    "",
  ];
  for (const colour of hostileColours) {
    it(`refuses the colour ${JSON.stringify(colour)}`, () => {
      const t = tokens((x) => void (x.colors.states.error = colour));
      expect(() => tokensToCss(t)).toThrow(RangeError);
      expect(() => tokensToCss(t)).toThrow(/tokens\.colors\.states\.error/);
    });
  }

  it("refuses values off a scale: ratio, step names, spacing, motion", () => {
    const bad: ((t: DesignTokens) => void)[] = [
      (t) => void ((t.typeScale as { ratio: number }).ratio = 1.3),
      (t) => void ((t as { radius: string }).radius = "xl"),
      (t) => void ((t as { shadows: string }).shadows = "0 0 0 red"),
      (t) => void ((t as { buttonStyle: string }).buttonStyle = "ghost"),
      (t) => void ((t as { motion: string }).motion = "wild"),
      (t) => void (t.typeScale.baseSize = 16.5),
      (t) => void (t.typeScale.baseSize = Number.NaN),
      (t) => void (t.typeScale.baseSize = Number.POSITIVE_INFINITY),
      (t) => void ((t.spacing as { scale: number[] }).scale = [4, 8, 16]),
    ];
    for (const patch of bad) {
      expect(() => tokensToCss(tokens(patch))).toThrow(RangeError);
    }
  });

  it("refuses an unknown key instead of writing it", () => {
    const t = tokens(
      (x) => void ((x as Record<string, unknown>).extra = "a; b"),
    );
    expect(() => tokensToCss(t)).toThrow(RangeError);
  });

  it("refuses something that is not tokens", () => {
    for (const bad of [null, undefined, 1, "x", [], {}]) {
      expect(() => tokensToCss(bad as unknown as DesignTokens)).toThrow(
        RangeError,
      );
    }
  });

  it("the output never contains a character a name could use to escape", () => {
    // Every value that can come from a token, over a sweep of valid ones.
    const css = tokensToCss(
      tokens((t) => {
        t.fonts.heading.family = "M PLUS 1p";
        t.fonts.body.family = "Source-Sans 3";
      }),
    );
    expect(css).toContain(
      '--font-heading: "M PLUS 1p", system-ui, sans-serif;',
    );
    expect(css).toContain(
      '--font-body: "Source-Sans 3", system-ui, sans-serif;',
    );
    expect(css.match(/"/g)).toHaveLength(4);
  });

  it("the serif fallback adds only its own two quotes, and a hostile name still throws", () => {
    const css = tokensToCss(
      tokens((t) => void (t.fonts.heading.family = "Playfair Display")),
    );
    // body (Inter): 2; heading: 2 around the name + 2 around "Times New Roman".
    expect(css.match(/"/g)).toHaveLength(2 + 2 + 2);
    const hostile = tokens(
      (t) => void (t.fonts.heading.family = 'Lora", serif; } body { x: "'),
    );
    expect(() => tokensToCss(hostile)).toThrow(RangeError);
  });
});

describe("never throws on valid tokens, never changes them", () => {
  it("DEFAULT_TOKENS (deeply frozen)", () => {
    expect(() => tokensToCss(DEFAULT_TOKENS)).not.toThrow();
  });

  it("every combination of ratio, base size, fluid, radius, shadow, button and motion", () => {
    for (const ratio of TYPE_SCALE_RATIOS) {
      for (let base = BASE_SIZE_MIN; base <= BASE_SIZE_MAX; base++) {
        for (const fluid of [true, false]) {
          expect(() => tokensToCss(withType(base, ratio, fluid))).not.toThrow();
        }
      }
    }
    for (const radius of RADIUS_STEPS)
      for (const shadows of SHADOW_STEPS)
        for (const buttonStyle of BUTTON_STYLES)
          for (const motion of MOTION_STEPS) {
            const t = tokens((x) =>
              Object.assign(x, { radius, shadows, buttonStyle, motion }),
            );
            expect(() => tokensToCss(t)).not.toThrow();
          }
  });

  it("every palette the generator makes over a sweep of primaries", () => {
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    let count = 0;
    for (let r = 0; r < 256; r += 51)
      for (let g = 0; g < 256; g += 51)
        for (let b = 0; b < 256; b += 51) {
          const t = tokens(
            (x) =>
              void (x.colors = generatePalette(`#${hex(r)}${hex(g)}${hex(b)}`)),
          );
          const css = tokensToCss(t);
          expect(css).toContain(
            `--color-primary: #${hex(r)}${hex(g)}${hex(b)};`,
          );
          count++;
        }
    expect(count).toBe(216);
  });

  it("the three valid fixture specs", () => {
    expect(validFixtureNames()).toHaveLength(3);
    for (const name of validFixtureNames()) {
      const spec = siteSpecSchema.parse(validFixture(name));
      expect(() => tokensToCss(spec.design.tokens)).not.toThrow();
    }
  });

  it("does not mutate the tokens it is given", () => {
    const t = tokens();
    const before = structuredClone(t);
    tokensToCss(t);
    tokensToCssVariables(t);
    expect(t).toEqual(before);
  });

  it("does not mutate a frozen spec's tokens or return anything that points into them", () => {
    const spec = siteSpecSchema.parse(validFixture("valid-small"));
    const frozen = structuredClone(spec.design.tokens);
    const vars = tokensToCssVariables(frozen);
    expect(Object.values(vars).every((v) => typeof v === "string")).toBe(true);
    expect(frozen).toEqual(spec.design.tokens);
  });

  it("different tokens give different CSS", () => {
    expect(tokensToCss(withType(16, 1.25, true))).not.toBe(
      tokensToCss(withType(18, 1.25, true)),
    );
    expect(
      tokensToCss(tokens((t) => void (t.colors.primary = "#000000"))),
    ).not.toBe(tokensToCss(DEFAULT_TOKENS));
  });
});
