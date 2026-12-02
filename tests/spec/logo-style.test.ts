import { describe, expect, it } from "vitest";
import { LOGO_SIZES, logoStyleSchema, siteSpecSchema } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P3.19: how the header logo looks (background colour, size), kept in the spec.

describe("logoStyleSchema", () => {
  it("accepts a background colour, a size, or both", () => {
    expect(
      logoStyleSchema.safeParse({ backgroundColor: "#112233" }).success,
    ).toBe(true);
    expect(logoStyleSchema.safeParse({ size: "lg" }).success).toBe(true);
    expect(
      logoStyleSchema.safeParse({ backgroundColor: "#112233", size: "sm" })
        .success,
    ).toBe(true);
    expect(LOGO_SIZES).toEqual(["sm", "md", "lg"]);
  });

  it("refuses an empty style, a bad colour, an unknown size and unknown keys", () => {
    expect(logoStyleSchema.safeParse({}).success).toBe(false);
    expect(logoStyleSchema.safeParse({ backgroundColor: "red" }).success).toBe(
      false,
    );
    expect(logoStyleSchema.safeParse({ size: "huge" }).success).toBe(false);
    expect(logoStyleSchema.safeParse({ size: "sm", css: "x" }).success).toBe(
      false,
    );
  });

  it("is optional on a site's meta, with no schema version change", () => {
    const spec = fixtureSpec("valid-studio");
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const styled = {
      ...spec,
      meta: { ...spec.meta, logoStyle: { size: "lg" } },
    };
    expect(siteSpecSchema.safeParse(styled).success).toBe(true);
    const bad = { ...spec, meta: { ...spec.meta, logoStyle: {} } };
    expect(siteSpecSchema.safeParse(bad).success).toBe(false);
  });
});
