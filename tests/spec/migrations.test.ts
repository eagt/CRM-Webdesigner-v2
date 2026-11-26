import { describe, expect, it } from "vitest";
import {
  CURRENT_SCHEMA_VERSION,
  migrateSpec,
  siteSpecSchema,
  SpecMigrationError,
  specMigrations,
  SPACING_SCALE,
  TYPE_SCALE_RATIOS,
} from "@/spec";
import { at, deepFreeze, type Json } from "./helpers";
import { oldVersionFixture, oldVersionFixtureNames } from "./fixtures";

// The real migration history. Version 2 (P2.1) turned the placeholder tokens
// into the real ones: fixed spacing, closed ratio list, whole-pixel body size,
// safe font names and the `motion` token.

const tokensOf = (spec: unknown) => at(spec, "design", "tokens");

/** A version 1 spec with `edit` applied to its tokens. */
function v1(edit: (tokens: Json) => void): Json {
  const spec = oldVersionFixture("v1-loose-tokens");
  edit(tokensOf(spec));
  return spec;
}

function errorOf(run: () => unknown): SpecMigrationError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(SpecMigrationError);
    return error as SpecMigrationError;
  }
  throw new Error("Expected a SpecMigrationError, but nothing was thrown");
}

describe("the 1 -> 2 step (design tokens)", () => {
  it("is registered, and version 1 fixtures exist for it", () => {
    expect(specMigrations[1]).toBeTypeOf("function");
    expect(oldVersionFixtureNames()).toEqual(
      expect.arrayContaining(["v1-loose-tokens", "v1-studio"]),
    );
  });

  describe.each(oldVersionFixtureNames())("%s", (name) => {
    it("is a version 1 spec that the current schema refuses as it is", () => {
      const old = oldVersionFixture(name);
      expect(old.schemaVersion).toBe(1);
      expect(siteSpecSchema.safeParse(old).success).toBe(false);
    });

    it("migrates to a valid current spec, with every other block untouched", () => {
      const old = oldVersionFixture(name);
      const migrated = migrateSpec(old);
      expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(siteSpecSchema.safeParse(migrated).success).toBe(true);
      const withoutDesign = (spec: object) => {
        const copy: Record<string, unknown> = { ...spec };
        delete copy.design;
        delete copy.schemaVersion;
        return copy;
      };
      const oldDesign = old.design;
      const newDesign = migrated.design;
      expect(withoutDesign(migrated)).toEqual(withoutDesign(old));
      // The template, designMd, colours, fonts' sources and the names survive.
      expect(newDesign.template).toBe(at(oldDesign).template);
      expect(newDesign.designMd).toEqual(at(oldDesign).designMd);
      expect(newDesign.tokens.colors).toEqual(at(oldDesign, "tokens").colors);
      expect(newDesign.tokens.radius).toBe(at(oldDesign, "tokens").radius);
      expect(newDesign.tokens.shadows).toBe(at(oldDesign, "tokens").shadows);
      expect(newDesign.tokens.buttonStyle).toBe(
        at(oldDesign, "tokens").buttonStyle,
      );
      expect(newDesign.tokens.typeScale.fluid).toBe(
        at(oldDesign, "tokens", "typeScale").fluid,
      );
    });

    it("does not change its input, even when frozen", () => {
      const old = deepFreeze(oldVersionFixture(name));
      expect(() => migrateSpec(old)).not.toThrow();
      expect(old).toEqual(oldVersionFixture(name));
    });

    it("migrates the same way twice, and the result is stable under migrateSpec", () => {
      const first = migrateSpec(oldVersionFixture(name));
      expect(migrateSpec(oldVersionFixture(name))).toEqual(first);
      expect(migrateSpec(first)).toEqual(first);
    });
  });

  it("v1-studio: replaces the custom spacing scale, keeps a valid size and ratio, adds motion none", () => {
    const old = oldVersionFixture("v1-studio");
    expect(tokensOf(old).spacing).toEqual({
      scale: [4, 8, 12, 16, 24, 32, 48, 64, 96, 128],
    });
    const tokens = migrateSpec(old).design.tokens;
    expect(tokens.spacing.scale).toEqual([...SPACING_SCALE]);
    expect(tokens.typeScale).toEqual({ baseSize: 17, ratio: 1.2, fluid: true });
    expect(tokens.fonts).toEqual(tokensOf(old).fonts);
    expect(tokens.motion).toBe("none");
  });

  it("v1-loose-tokens: snaps the ratio (1.3 to 1.333) and the body size (17.5 to 18), cleans the font names", () => {
    const old = oldVersionFixture("v1-loose-tokens");
    expect(tokensOf(old).typeScale).toEqual({
      baseSize: 17.5,
      ratio: 1.3,
      fluid: false,
    });
    const tokens = migrateSpec(old).design.tokens;
    expect(tokens.typeScale).toEqual({
      baseSize: 18,
      ratio: 1.333,
      fluid: false,
    });
    expect(tokens.fonts.heading.family).toBe("Playfair Display Variable");
    expect(tokens.fonts.body.family).toBe("Inter bodydisplaynone");
    expect(tokens.spacing.scale).toEqual([...SPACING_SCALE]);
    expect(tokens.motion).toBe("none");
  });

  describe("snaps a ratio to the nearest listed one", () => {
    it.each([
      [1.067, 1.125],
      [1.125, 1.125],
      [1.15, 1.125],
      [1.17, 1.2],
      [1.2, 1.2],
      [1.3, 1.333],
      [1.333, 1.333],
      [1.4, 1.414],
      [1.45, 1.414],
      [1.5, 1.5],
      [1.75, 1.5],
      [2, 1.5],
    ])("%s -> %s", (ratio, expected) => {
      const migrated = migrateSpec(
        v1((t) => {
          at(t, "typeScale").ratio = ratio;
        }),
      );
      expect(migrated.design.tokens.typeScale.ratio).toBe(expected);
      expect(TYPE_SCALE_RATIOS).toContain(
        migrated.design.tokens.typeScale.ratio,
      );
    });
  });

  describe("cleans a font family to what version 2 allows", () => {
    it.each([
      ["Playfair Display", "Playfair Display"],
      ["Roboto-Slab", "Roboto-Slab"],
      ["Source Sans 3", "Source Sans 3"],
      ["Playfair Display (Variable)", "Playfair Display Variable"],
      ["  Inter  ", "Inter"],
      ["Open   Sans", "Open Sans"],
      ['Open "Sans"', "Open Sans"],
      ["-Inter-", "Inter"],
      ["Inter; } body { display: none", "Inter body display none"],
      ["Inter/Bold", "InterBold"],
      ["Raleway é", "Raleway"],
      ["x".repeat(80), "x".repeat(64)],
      [`${"x".repeat(63)} y`, "x".repeat(63)],
    ])("%j -> %j", (family, expected) => {
      const migrated = migrateSpec(
        v1((t) => {
          at(t, "fonts", "body").family = family;
        }),
      );
      expect(migrated.design.tokens.fonts.body.family).toBe(expected);
    });

    it("never invents a name: a family with nothing usable left is reported by the schema", () => {
      const error = errorOf(() =>
        migrateSpec(
          v1((t) => {
            at(t, "fonts", "body").family = "***";
          }),
        ),
      );
      expect(error.code).toBe("invalid_spec");
      expect(error.fromVersion).toBe(1);
      expect(error.issues.map((i) => i.path.join("."))).toEqual([
        "design.tokens.fonts.body.family",
      ]);
    });
  });

  describe("body size", () => {
    it.each([
      [16, 16],
      [16.4, 16],
      [16.5, 17],
      [23.6, 24],
      [24, 24],
    ])("%s -> %s", (baseSize, expected) => {
      const migrated = migrateSpec(
        v1((t) => {
          at(t, "typeScale").baseSize = baseSize;
        }),
      );
      expect(migrated.design.tokens.typeScale.baseSize).toBe(expected);
    });

    it("still refuses a body size under 16 (it never raises one silently)", () => {
      const error = errorOf(() =>
        migrateSpec(
          v1((t) => {
            at(t, "typeScale").baseSize = 15;
          }),
        ),
      );
      expect(error.issues.map((i) => i.path.join("."))).toEqual([
        "design.tokens.typeScale.baseSize",
      ]);
    });
  });

  describe("leaves what it does not understand for the schema to report", () => {
    it("a spec with no tokens", () => {
      const old = oldVersionFixture("v1-studio");
      delete at(old, "design").tokens;
      const error = errorOf(() => migrateSpec(old));
      expect(error.code).toBe("invalid_spec");
      expect(error.issues.map((i) => i.path.join("."))).toEqual([
        "design.tokens",
      ]);
    });

    it("a design block that is not an object", () => {
      const old = oldVersionFixture("v1-studio");
      old.design = "dark";
      const error = errorOf(() => migrateSpec(old));
      expect(error.issues.map((i) => i.path.join("."))).toEqual(["design"]);
    });

    it("tokens that are not an object", () => {
      const old = oldVersionFixture("v1-studio");
      at(old, "design").tokens = [];
      const error = errorOf(() => migrateSpec(old));
      expect(error.issues.map((i) => i.path.join("."))).toEqual([
        "design.tokens",
      ]);
    });

    it("a ratio that is text and a body size that is text", () => {
      const error = errorOf(() =>
        migrateSpec(
          v1((t) => {
            at(t, "typeScale").ratio = "1.25";
            at(t, "typeScale").baseSize = "16";
          }),
        ),
      );
      expect(error.issues.map((i) => i.path.join(".")).sort()).toEqual([
        "design.tokens.typeScale.baseSize",
        "design.tokens.typeScale.ratio",
      ]);
    });

    it("a font that is not an object, and spacing that is not an object", () => {
      const error = errorOf(() =>
        migrateSpec(
          v1((t) => {
            at(t, "fonts").body = "Inter";
            t.spacing = [4, 8];
          }),
        ),
      );
      expect(error.issues.map((i) => i.path.join(".")).sort()).toEqual([
        "design.tokens.fonts.body",
        "design.tokens.spacing",
      ]);
    });

    it("an unknown key in a token block is still reported", () => {
      const error = errorOf(() =>
        migrateSpec(
          v1((t) => {
            at(t, "typeScale").lineHeight = 1.5;
          }),
        ),
      );
      expect(error.issues.map((i) => i.path.join("."))).toEqual([
        "design.tokens.typeScale",
      ]);
    });

    it("keeps a motion that is already there (and the schema judges it)", () => {
      const ok = migrateSpec(
        v1((t) => {
          t.motion = "subtle";
        }),
      );
      expect(ok.design.tokens.motion).toBe("subtle");
      const error = errorOf(() =>
        migrateSpec(
          v1((t) => {
            t.motion = "wild";
          }),
        ),
      );
      expect(error.issues.map((i) => i.path.join("."))).toEqual([
        "design.tokens.motion",
      ]);
    });
  });
});
