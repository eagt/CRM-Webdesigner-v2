import { describe, expectTypeOf, it } from "vitest";
import type {
  DesignTokens,
  Form,
  MediaItem,
  NavLink,
  Page,
  Section,
  SiteSource,
  SiteSpec,
  SiteStatus,
} from "@/spec";
import { siteSpecSchema } from "@/spec";

// These are type-level tests. Vitest runs them as no-ops; the real check is
// `pnpm typecheck` (tsc), which fails if an inferred type drifts from what
// the schema should produce.

describe("types inferred from the schema", () => {
  it("SiteSpec has exactly the top-level blocks of the spec outline", () => {
    expectTypeOf<keyof SiteSpec>().toEqualTypeOf<
      | "meta"
      | "source"
      | "design"
      | "pages"
      | "mediaLibrary"
      | "galleries"
      | "blog"
      | "navigation"
      | "forms"
      | "redirects"
    >();
  });

  it("the schema output is the exported SiteSpec type", () => {
    expectTypeOf<
      ReturnType<typeof siteSpecSchema.parse>
    >().toEqualTypeOf<SiteSpec>();
  });

  it("status is a closed union", () => {
    expectTypeOf<SiteStatus>().toEqualTypeOf<
      "draft" | "in_review" | "published"
    >();
    expectTypeOf<SiteSpec["meta"]["status"]>().toEqualTypeOf<SiteStatus>();
  });

  it("source is a union discriminated on origin", () => {
    expectTypeOf<SiteSource["origin"]>().toEqualTypeOf<
      "url" | "questionnaire"
    >();
    expectTypeOf<
      Extract<SiteSource, { origin: "url" }>["sourceUrl"]
    >().toEqualTypeOf<string>();
    expectTypeOf<
      Extract<SiteSource, { origin: "questionnaire" }>
    >().toHaveProperty("questionnaireAnswers");
    expectTypeOf<Extract<SiteSource, { origin: "url" }>>().not.toHaveProperty(
      "questionnaireAnswers",
    );
  });

  it("collections are arrays of the block types", () => {
    expectTypeOf<SiteSpec["pages"]>().toEqualTypeOf<Page[]>();
    expectTypeOf<SiteSpec["mediaLibrary"]>().toEqualTypeOf<MediaItem[]>();
    expectTypeOf<SiteSpec["forms"]>().toEqualTypeOf<Form[]>();
    expectTypeOf<Page["sections"]>().toEqualTypeOf<Section[]>();
    expectTypeOf<SiteSpec["navigation"]["header"]>().toEqualTypeOf<NavLink[]>();
  });

  it("design values are names or scales, not free-form CSS", () => {
    expectTypeOf<DesignTokens["radius"]>().toEqualTypeOf<
      "none" | "sm" | "md" | "lg" | "full"
    >();
    expectTypeOf<DesignTokens["buttonStyle"]>().toEqualTypeOf<
      "solid" | "outline" | "soft"
    >();
    expectTypeOf<DesignTokens["spacing"]["scale"]>().toEqualTypeOf<number[]>();
  });

  it("optional keys are optional and required keys are required", () => {
    expectTypeOf<SiteSpec["meta"]["domain"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<SiteSpec["meta"]["name"]>().toEqualTypeOf<string>();
    expectTypeOf<MediaItem["alt"]>().toEqualTypeOf<string>();
    expectTypeOf<MediaItem["licenceNote"]>().toEqualTypeOf<
      string | undefined
    >();
  });
});
