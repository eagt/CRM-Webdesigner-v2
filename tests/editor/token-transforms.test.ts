import { describe, expect, it } from "vitest";
import {
  applyContrastFixes,
  applyPalette,
  setBaseSize,
  setButtonStyle,
  setColor,
  setFluid,
  setFont,
  setFontPairing,
  setMotion,
  setRadius,
  setShadows,
  setTypeRatio,
} from "@/editor/token-transforms";
import {
  colourWarnings,
  colorPath,
  largeFixedHeading,
  LARGE_FIXED_HEADING_PX,
  warningsFor,
} from "@/editor/token-warnings";
import {
  BUTTON_STYLES,
  checkContrast,
  CURATED_FONTS,
  FONT_PAIRINGS,
  MOTION_STEPS,
  RADIUS_STEPS,
  SHADOW_STEPS,
  siteSpecSchema,
  TYPE_SCALE_RATIOS,
  type SiteSpec,
} from "@/spec";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.5: the token edits are pure functions of the spec. Each control can only
// produce a value the schema accepts, the other tokens stay as they were, the
// input is never changed, and a hand edit makes the template `custom`.

const studio = fixtureSpec("valid-studio");
const essential = editedSpec("valid-studio", (raw) => {
  (at(raw, "design") as { template: string }).template = "essential";
});

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  expect(result.ok).toBe(true);
  return result as Extract<T, { ok: true }>;
}

/** The spec with one token group replaced, to check that the rest is untouched. */
const without = (spec: SiteSpec, ...keys: string[]) => {
  const copy = structuredClone(spec) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a generic walk over a spec to delete named token keys
  for (const key of keys) {
    const parts = key.split(".");
    const last = parts.pop()!;
    let node = copy.design.tokens;
    for (const part of parts) node = node[part];
    delete node[last];
  }
  delete copy.design.template;
  return copy;
};

describe("every control produces a spec the schema accepts", () => {
  it("sets each colour, in lower case, and leaves the others alone", () => {
    for (const key of [
      "primary",
      "secondary",
      "background",
      "text",
      "success",
      "warning",
      "error",
      "info",
    ] as const) {
      const result = ok(setColor(studio, key, "#ABCDEF"));
      expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
      const sub = ["success", "warning", "error", "info"].includes(key)
        ? `colors.states.${key}`
        : `colors.${key}`;
      expect(without(result.spec, sub)).toEqual(without(studio, sub));
      const read = ["success", "warning", "error", "info"].includes(key)
        ? result.spec.design.tokens.colors.states[
            key as "success" | "warning" | "error" | "info"
          ]
        : result.spec.design.tokens.colors[
            key as "primary" | "secondary" | "background" | "text"
          ];
      expect(read).toBe("#abcdef");
    }
  });

  it("refuses a colour that is not a 6-digit hex", () => {
    for (const bad of [
      "red",
      "#fff",
      "#12345",
      "#1234567",
      "1d4ed8",
      "",
      "#gggggg",
      "url(x)",
    ]) {
      expect(setColor(studio, "primary", bad)).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
  });

  it("sets the type ratio from the six, refusing anything else", () => {
    for (const ratio of TYPE_SCALE_RATIOS) {
      const other = ratio === 1.125 ? 1.5 : 1.125;
      const start = setTypeRatio(studio, other);
      const from = start.ok ? start.spec : studio;
      expect(
        (from.design.tokens.typeScale.ratio === ratio
          ? { spec: from }
          : ok(setTypeRatio(from, ratio))
        ).spec.design.tokens.typeScale.ratio,
      ).toBe(ratio);
    }
    for (const bad of [1.3, 1, 2, 0, -1.25, Number.NaN, Infinity]) {
      expect(setTypeRatio(studio, bad)).toEqual({
        ok: false,
        reason: "not-on-scale",
      });
    }
  });

  it("sets the body size from 16 to 24 whole px, refusing the rest", () => {
    for (let px = 16; px <= 24; px++) {
      const start = setBaseSize(studio, px === 16 ? 17 : 16);
      const from = start.ok ? start.spec : studio;
      const result =
        from.design.tokens.typeScale.baseSize === px
          ? { spec: from }
          : ok(setBaseSize(from, px));
      expect(result.spec.design.tokens.typeScale.baseSize).toBe(px);
    }
    for (const bad of [15, 25, 16.5, 0, -16, Number.NaN]) {
      expect(setBaseSize(studio, bad)).toEqual({
        ok: false,
        reason: "not-on-scale",
      });
    }
  });

  it("sets fluid on and off", () => {
    const on = ok(setFluid(studio, !studio.design.tokens.typeScale.fluid)).spec;
    expect(on.design.tokens.typeScale.fluid).toBe(
      !studio.design.tokens.typeScale.fluid,
    );
    expect(setFluid(studio, "yes" as unknown as boolean)).toEqual({
      ok: false,
      reason: "not-on-scale",
    });
  });

  it.each([
    ["radius", setRadius, RADIUS_STEPS],
    ["shadows", setShadows, SHADOW_STEPS],
    ["buttonStyle", setButtonStyle, BUTTON_STYLES],
    ["motion", setMotion, MOTION_STEPS],
  ] as const)("%s: every step, and nothing else", (key, edit, steps) => {
    for (const step of steps) {
      const current = studio.design.tokens[key];
      if (step === current) {
        expect(edit(studio, step)).toEqual({ ok: false, reason: "unchanged" });
        continue;
      }
      const result = ok(edit(studio, step));
      expect(result.spec.design.tokens[key]).toBe(step);
      expect(without(result.spec, key)).toEqual(without(studio, key));
    }
    for (const bad of ["xl", "", "10px", "SOLID", "__proto__"]) {
      expect(edit(studio, bad)).toEqual({ ok: false, reason: "not-on-scale" });
    }
  });

  it("offers only curated fonts, and stores the canonical spelling", () => {
    const font = CURATED_FONTS.find(
      (f) =>
        f.family !== studio.design.tokens.fonts.heading.family &&
        f.roles.includes("heading"),
    )!;
    const result = ok(setFont(studio, "heading", font.family.toLowerCase()));
    expect(result.spec.design.tokens.fonts.heading).toEqual({
      family: font.family,
      source: "google",
    });
    expect(result.spec.design.tokens.fonts.body).toEqual(
      studio.design.tokens.fonts.body,
    );
    for (const bad of [
      "Comic Sans",
      "Arial; }",
      "",
      "x".repeat(80),
      "Inter\"'",
    ]) {
      expect(setFont(studio, "body", bad)).toEqual({
        ok: false,
        reason: "not-curated",
      });
    }
  });

  it("sets both fonts from a pairing, refusing an unknown id", () => {
    for (const pairing of FONT_PAIRINGS) {
      const result = setFontPairing(studio, pairing.id);
      if (!result.ok) {
        expect(result.reason).toBe("unchanged");
        continue;
      }
      expect(result.spec.design.tokens.fonts.heading.family).toBe(
        pairing.heading,
      );
      expect(result.spec.design.tokens.fonts.body.family).toBe(pairing.body);
    }
    expect(setFontPairing(studio, "nope")).toEqual({
      ok: false,
      reason: "not-curated",
    });
  });

  it("never touches the spacing scale", () => {
    const result = ok(
      setRadius(studio, studio.design.tokens.radius === "lg" ? "sm" : "lg"),
    );
    expect(result.spec.design.tokens.spacing).toEqual(
      studio.design.tokens.spacing,
    );
  });
});

describe("the template rule", () => {
  it("sets design.template to custom on any change", () => {
    expect(essential.design.template).toBe("essential");
    const result = ok(
      setRadius(
        essential,
        essential.design.tokens.radius === "lg" ? "sm" : "lg",
      ),
    );
    expect(result.spec.design.template).toBe("custom");
  });

  it("leaves the template alone when nothing changes", () => {
    const same = setRadius(essential, essential.design.tokens.radius);
    expect(same).toEqual({ ok: false, reason: "unchanged" });
    expect(essential.design.template).toBe("essential");
  });

  it("keeps designMd and the rest of the spec", () => {
    const result = ok(
      setMotion(
        studio,
        studio.design.tokens.motion === "none" ? "subtle" : "none",
      ),
    );
    expect(result.spec.pages).toEqual(studio.pages);
    expect(result.spec.mediaLibrary).toEqual(studio.mediaLibrary);
    expect(result.spec.meta).toEqual(studio.meta);
  });
});

describe("purity", () => {
  it("never mutates its input", () => {
    const before = JSON.stringify(studio);
    setColor(studio, "primary", "#123456");
    applyPalette(studio, "#445566");
    applyContrastFixes(studio);
    setFont(studio, "heading", "Lora");
    setTypeRatio(studio, 1.5);
    setBaseSize(studio, 20);
    setFluid(studio, false);
    expect(JSON.stringify(studio)).toBe(before);
  });

  it("never throws, whatever it is given", () => {
    const weird: unknown[] = [undefined, null, {}, [], "x", 1e999];
    for (const value of weird) {
      expect(() => setColor(studio, "primary", value as string)).not.toThrow();
      expect(() => setRadius(studio, value as string)).not.toThrow();
      expect(() => setBaseSize(studio, value as number)).not.toThrow();
      expect(() => setFont(studio, "body", value as string)).not.toThrow();
      expect(() => applyPalette(studio, value as string)).not.toThrow();
    }
  });
});

describe("contrast wiring", () => {
  const pale = ok(setColor(studio, "primary", "#ffeb99")).spec;

  it("warns beside the colour that fails, with a suggested shade that passes", () => {
    const warnings = colourWarnings(pale.design.tokens);
    const own = warningsFor(warnings, "primary");
    expect(own.length).toBeGreaterThan(0);
    expect(own[0].path).toBe(colorPath("primary"));
    expect(warningsFor(warnings, "text")).toEqual([]);

    const fixed = ok(setColor(pale, "primary", own[0].suggestion.hex)).spec;
    expect(warningsFor(colourWarnings(fixed.design.tokens), "primary")).toEqual(
      [],
    );
  });

  it("maps every colour key to the path the checker reports", () => {
    const bad = structuredClone(studio.design.tokens.colors);
    for (const key of ["text", "secondary", "primary"] as const)
      bad[key] = "#fafafa";
    for (const key of ["success", "warning", "error", "info"] as const)
      bad.states[key] = "#fafafa";
    bad.background = "#ffffff";
    const paths = new Set(
      checkContrast(bad).findings.map((finding) => finding.path),
    );
    for (const key of [
      "text",
      "secondary",
      "primary",
      "success",
      "warning",
      "error",
      "info",
    ] as const) {
      expect(paths.has(colorPath(key))).toBe(true);
    }
  });

  it("applyContrastFixes fixes every failing colour and nothing else", () => {
    const worse = ok(setColor(pale, "secondary", "#e0e0e0")).spec;
    const result = ok(applyContrastFixes(worse));
    expect(checkContrast(result.spec.design.tokens.colors).passes).toBe(true);
    const failing = [
      ...new Set(
        checkContrast(worse.design.tokens.colors).findings.map((f) => f.path),
      ),
    ].sort();
    expect(failing).toContain(colorPath("primary"));
    expect(failing).toContain(colorPath("secondary"));
    expect(result.adjustments.map((a) => a.path).sort()).toEqual(failing);
    expect(result.spec.design.tokens.colors.background).toBe(
      worse.design.tokens.colors.background,
    );
    expect(result.spec.design.tokens.colors.text).toBe(
      worse.design.tokens.colors.text,
    );
  });

  it("applyContrastFixes is unchanged when everything passes", () => {
    const passing = ok(applyPalette(studio, "#1d4ed8")).spec;
    expect(applyContrastFixes(passing)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });

  it("applyPalette makes a palette that passes, and reports a primary it moved", () => {
    const result = ok(applyPalette(studio, "#ffeb99"));
    expect(checkContrast(result.spec.design.tokens.colors).passes).toBe(true);
    expect(result.adjustments.length).toBeGreaterThan(0);
    expect(result.spec.design.template).toBe("custom");
    expect(applyPalette(studio, "yellow")).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});

describe("the large type scale with fluid off", () => {
  const scale = (ratio: number, baseSize: number, fluid: boolean) =>
    ({ ratio, baseSize, fluid }) as Parameters<typeof largeFixedHeading>[0];

  it("warns when the page heading would be over the limit at every width", () => {
    const restaurant = fixtureSpec("valid-restaurant").design.tokens.typeScale;
    expect(restaurant.fluid).toBe(false);
    const warning = largeFixedHeading(restaurant);
    expect(warning).not.toBeNull();
    expect(warning!.px).toBeGreaterThan(LARGE_FIXED_HEADING_PX);
  });

  it("does not warn for fluid sizing, or a modest fixed scale", () => {
    expect(largeFixedHeading(scale(1.5, 24, true))).toBeNull();
    expect(largeFixedHeading(scale(1.125, 16, false))).toBeNull();
    expect(largeFixedHeading(scale(1.25, 16, false))).toBeNull();
  });

  it("is exactly at the limit: 64px does not warn, more does", () => {
    // 16 * 1.25^5 = 48.8; 16 * 1.414^5 = 90.2
    expect(largeFixedHeading(scale(1.25, 16, false))).toBeNull();
    expect(largeFixedHeading(scale(1.414, 16, false))).not.toBeNull();
  });
});
