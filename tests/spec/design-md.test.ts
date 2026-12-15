import { describe, expect, it } from "vitest";
import {
  checkContrast,
  findCuratedFont,
  parseDesignMd,
  designMdResultSchema,
  siteSpecSchema,
  SPACING_SCALE,
  tokensSchema,
} from "@/spec";
import { validFixture, validFixtureNames } from "./fixtures";
import { at } from "./helpers";

const input = `# Design
## Colours
- Primary: #ffff00
- Secondary: #336699
- Background: #ffffff
- Text: #eeeeee
## Fonts
- Heading: Playfair Display
- Body: Inter
## Spacing
- Card gap: 19px
## Guidelines
- Use generous whitespace.
- Keep illustrations simple.`;

describe("DESIGN.md", () => {
  it("extracts and maps colours, curated fonts, spacing and guidelines", () => {
    const result = parseDesignMd(input);
    expect(result.tokens.fonts.heading.family).toBe("Playfair Display");
    expect(result.tokens.fonts.body.family).toBe("Inter");
    expect(result.tokens.spacing.scale).toEqual(SPACING_SCALE);
    expect(result.designMd.guidelines).toEqual([
      "Use generous whitespace.",
      "Keep illustrations simple.",
    ]);
    expect(result.report.adjusted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "spacing.card gap",
          from: "19px",
          to: "16px",
        }),
        expect.objectContaining({ field: "colors.primary" }),
        expect.objectContaining({ field: "colors.text" }),
      ]),
    );
    expect(checkContrast(result.tokens.colors).passes).toBe(true);
    expect(designMdResultSchema.safeParse(result).success).toBe(true);
    expect(tokensSchema.safeParse(result.tokens).success).toBe(true);
    const spec = validFixture("valid-small");
    Object.assign(at(spec, "design"), {
      tokens: result.tokens,
      designMd: result.designMd,
    });
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
  it("never uses unlisted or role-incompatible fonts and reports them", () => {
    const result = parseDesignMd(
      "## Fonts\n- Heading: Evil Font\n- Body: DM Serif Display",
    );
    for (const font of Object.values(result.tokens.fonts))
      expect(findCuratedFont(font.family)).toBeDefined();
    expect(result.report.ignored).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "fonts.heading",
          reason: "unlisted font",
        }),
        expect.objectContaining({
          field: "fonts.body",
          reason: "font unsuitable for role",
        }),
      ]),
    );
  });
  it("handles empty, malformed and hostile text deterministically", () => {
    for (const text of [
      "",
      "# nonsense\n- Primary: nope",
      "## Fonts\n- Body: Inter;url(https://evil.test)",
      "<script>alert(1)</script>\n## Guidelines\n- <img src=x onerror=alert(1)>",
    ]) {
      const result = parseDesignMd(text);
      expect(result).toEqual(parseDesignMd(text));
      expect(tokensSchema.safeParse(result.tokens).success).toBe(true);
      expect(JSON.stringify(result.designMd)).not.toMatch(/<script|<img/i);
    }
  });
  it("reports chosen colours in exactly one outcome and preserves legacy JSON", () => {
    const result = parseDesignMd(
      "## Colours\n- Primary: #ffff00\n- Background: #ffffff",
    );
    expect(
      result.report.adjusted.some((item) => item.field === "colors.primary"),
    ).toBe(true);
    expect(
      result.report.applied.some((item) => item.field === "colors.primary"),
    ).toBe(false);
    const spec = validFixture("valid-small");
    at(spec, "design").designMd = {
      format: "design-md-v1",
      old: [1, true, null],
    };
    expect(siteSpecSchema.parse(spec).design.designMd).toEqual({
      format: "design-md-v1",
      old: [1, true, null],
    });
  });
  it("records unknown and duplicate values and never reads fenced code", () => {
    const result = parseDesignMd(
      "## Colours\n- Primary: #123456\n- Primary: #abcdef\n- Accent: red\n```\n- Background: #000000\n```",
    );
    expect(result.report.ignored.length).toBeGreaterThanOrEqual(4);
    expect(result.tokens.colors.background).not.toBe("#000000");
  });
  it("rejects huge files without processing a partial document", () => {
    expect(() => parseDesignMd("x".repeat(100_000))).toThrow();
  });
  it("keeps all stored fixture specs valid", () => {
    for (const name of validFixtureNames())
      expect(siteSpecSchema.safeParse(validFixture(name)).success).toBe(true);
  });
});
