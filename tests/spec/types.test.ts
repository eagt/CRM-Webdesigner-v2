import { describe, expectTypeOf, it } from "vitest";
import type {
  DesignTokens,
  Form,
  ImageMedia,
  MediaItem,
  MediaKind,
  VideoMedia,
  NavLink,
  Page,
  Section,
  SectionOf,
  SectionType,
  SiteSource,
  SiteSpec,
  SiteStatus,
} from "@/spec";
import type { z } from "zod";
import type { createDefaultTokens } from "@/spec";

type DefaultTokens = ReturnType<typeof createDefaultTokens>;
import {
  CURRENT_SCHEMA_VERSION,
  createMigrator,
  migrateSpec,
  siteSpecSchema,
  SpecMigrationError,
} from "@/spec";
import type { MigrationStep, SpecJson, SpecMigrationErrorCode } from "@/spec";

// These are type-level tests. Vitest runs them as no-ops; the real check is
// `pnpm typecheck` (tsc), which fails if an inferred type drifts from what
// the schema should produce.

describe("types inferred from the schema", () => {
  it("SiteSpec has exactly the top-level blocks of the spec outline", () => {
    expectTypeOf<keyof SiteSpec>().toEqualTypeOf<
      | "schemaVersion"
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

  it("a form endpoint is still a plain string (P1.4 checks the value, not the type)", () => {
    expectTypeOf<Form["endpoint"]>().toEqualTypeOf<string>();
    expectTypeOf<Form>().toHaveProperty("endpoint");
  });

  it("design values are names or scales, not free-form CSS", () => {
    expectTypeOf<DesignTokens["radius"]>().toEqualTypeOf<
      "none" | "sm" | "md" | "lg" | "full"
    >();
    expectTypeOf<DesignTokens["buttonStyle"]>().toEqualTypeOf<
      "solid" | "outline" | "soft"
    >();
    // P2.1: the spacing scale is one fixed tuple, the ratio one of six
    // numbers, and there is a motion token.
    expectTypeOf<DesignTokens["spacing"]["scale"]>().toEqualTypeOf<
      [4, 8, 16, 24, 32, 48, 64, 96]
    >();
    expectTypeOf<DesignTokens["typeScale"]["ratio"]>().toEqualTypeOf<
      1.125 | 1.2 | 1.25 | 1.333 | 1.414 | 1.5
    >();
    expectTypeOf<
      DesignTokens["typeScale"]["baseSize"]
    >().toEqualTypeOf<number>();
    expectTypeOf<DesignTokens["shadows"]>().toEqualTypeOf<
      "none" | "sm" | "md" | "lg"
    >();
    expectTypeOf<DesignTokens["motion"]>().toEqualTypeOf<"none" | "subtle">();
    expectTypeOf<DesignTokens["fonts"]["body"]["source"]>().toEqualTypeOf<
      "google" | "upload"
    >();
    expectTypeOf<DefaultTokens>().toEqualTypeOf<DesignTokens>();
  });

  it("optional keys are optional and required keys are required", () => {
    expectTypeOf<SiteSpec["meta"]["domain"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<SiteSpec["meta"]["name"]>().toEqualTypeOf<string>();
    expectTypeOf<ImageMedia["alt"]>().toEqualTypeOf<string>();
    expectTypeOf<ImageMedia["licenceNote"]>().toEqualTypeOf<
      string | undefined
    >();
  });

  it("Section is a union discriminated on type, one member per type", () => {
    expectTypeOf<SectionType>().toEqualTypeOf<
      | "hero"
      | "about"
      | "services"
      | "features"
      | "pricing"
      | "testimonials"
      | "team"
      | "gallery"
      | "faq"
      | "contact"
      | "cta"
      | "footer"
      | "blogPost"
      | "custom"
    >();
    expectTypeOf<Section["type"]>().toEqualTypeOf<SectionType>();
    expectTypeOf<SectionOf<"hero">>().toExtend<Section>();
    expectTypeOf<SectionOf<"hero">["type"]>().toEqualTypeOf<"hero">();
  });

  it("variant is a closed union per type", () => {
    expectTypeOf<SectionOf<"hero">["variant"]>().toEqualTypeOf<
      "centered" | "split" | "background"
    >();
    expectTypeOf<SectionOf<"faq">["variant"]>().toEqualTypeOf<
      "list" | "accordion"
    >();
    expectTypeOf<SectionOf<"custom">["variant"]>().toEqualTypeOf<"default">();
  });

  it("content is typed per section type", () => {
    expectTypeOf<
      SectionOf<"hero">["content"]["heading"]
    >().toEqualTypeOf<string>();
    expectTypeOf<SectionOf<"hero">["content"]["subheading"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<SectionOf<"hero">["content"]>().not.toHaveProperty("plans");
    expectTypeOf<
      SectionOf<"pricing">["content"]["plans"][number]["price"]
    >().toEqualTypeOf<string>();
    expectTypeOf<SectionOf<"faq">["content"]["items"]>().toEqualTypeOf<
      { question: string; answer: string }[]
    >();
    expectTypeOf<
      SectionOf<"gallery">["content"]["galleryId"]
    >().toEqualTypeOf<string>();
    expectTypeOf<
      SectionOf<"cta">["content"]["primaryButton"]["label"]
    >().toEqualTypeOf<string>();
    // P8.4a: the post list; both optional, so the `{}` stored before stays valid.
    expectTypeOf<SectionOf<"blogPost">["content"]>().toEqualTypeOf<{
      heading?: string | undefined;
      intro?: string | undefined;
    }>();
    type Block = SectionOf<"custom">["content"]["blocks"][number];
    expectTypeOf<Block["kind"]>().toEqualTypeOf<
      "heading" | "text" | "image" | "button" | "columns"
    >();
    type Columns = Extract<Block, { kind: "columns" }>;
    // A column holds every block but columns: one level of columns only.
    expectTypeOf<
      Columns["columns"][number]["blocks"][number]["kind"]
    >().toEqualTypeOf<"heading" | "text" | "image" | "button">();
  });

  it("narrowing on type narrows content", () => {
    const heading = (section: Section): string | undefined => {
      if (section.type === "hero") {
        expectTypeOf(section.content.heading).toEqualTypeOf<string>();
        return section.content.heading;
      }
      if (section.type === "services") {
        expectTypeOf(section.content.items).toBeArray();
        return section.content.heading;
      }
      return undefined;
    };
    expectTypeOf(heading).returns.toEqualTypeOf<string | undefined>();
  });

  it("the envelope fields are shared by every section", () => {
    expectTypeOf<Section["id"]>().toEqualTypeOf<string>();
    expectTypeOf<Section["media"]>().toEqualTypeOf<string[]>();
    expectTypeOf<Section["visible"]>().toEqualTypeOf<boolean>();
    expectTypeOf<Section["anchorId"]>().toEqualTypeOf<string | undefined>();
  });

  it("media is a union of image and video, discriminated on kind", () => {
    expectTypeOf<MediaKind>().toEqualTypeOf<"image" | "video">();
    expectTypeOf<MediaItem>().toEqualTypeOf<ImageMedia | VideoMedia>();
    expectTypeOf<VideoMedia["title"]>().toEqualTypeOf<string>();
    expectTypeOf<VideoMedia["poster"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<VideoMedia["source"]["type"]>().toEqualTypeOf<
      "upload" | "url" | "youtube" | "vimeo"
    >();
    expectTypeOf<
      Extract<VideoMedia["source"], { type: "youtube" }>
    >().not.toHaveProperty("url");
    expectTypeOf<VideoMedia>().not.toHaveProperty("alt");
    expectTypeOf<ImageMedia>().not.toHaveProperty("source");
  });

  it("hero, about and cta take a visual (image or video id); testimonials may carry a video", () => {
    expectTypeOf<SectionOf<"hero">["content"]["visual"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<SectionOf<"hero">["content"]>().not.toHaveProperty("image");
    expectTypeOf<
      SectionOf<"testimonials">["content"]["items"][number]["video"]
    >().toEqualTypeOf<string | undefined>();
  });

  it("schemaVersion is the current version as a literal, apart from meta.version", () => {
    expectTypeOf<SiteSpec["schemaVersion"]>().toEqualTypeOf<
      typeof CURRENT_SCHEMA_VERSION
    >();
    expectTypeOf<SiteSpec["schemaVersion"]>().toEqualTypeOf<2>();
    expectTypeOf<SiteSpec["meta"]["version"]>().toEqualTypeOf<number>();
    expectTypeOf<SiteSpec["meta"]>().not.toHaveProperty("schemaVersion");
  });
});

describe("types of the migration runner", () => {
  it("migrateSpec takes anything and returns a SiteSpec", () => {
    expectTypeOf(migrateSpec).parameters.toEqualTypeOf<[input: unknown]>();
    expectTypeOf(migrateSpec).returns.toEqualTypeOf<SiteSpec>();
  });

  it("a step takes and returns loosely typed JSON, never SiteSpec", () => {
    expectTypeOf<MigrationStep>().toEqualTypeOf<(spec: SpecJson) => SpecJson>();
    expectTypeOf<SpecJson>().not.toEqualTypeOf<SiteSpec>();
  });

  it("createMigrator returns the output type of the schema it is given", () => {
    const migrate = createMigrator({
      current: 1,
      steps: {},
      schema: siteSpecSchema,
    });
    expectTypeOf(migrate).returns.toEqualTypeOf<SiteSpec>();
    const loose = createMigrator({
      current: 1,
      steps: {},
      schema: undefined as unknown as z.ZodType<{ a: number }>,
    });
    expectTypeOf(loose).returns.toEqualTypeOf<{ a: number }>();
  });

  it("SpecMigrationError carries a closed code, versions and issues", () => {
    expectTypeOf<
      SpecMigrationError["code"]
    >().toEqualTypeOf<SpecMigrationErrorCode>();
    expectTypeOf<SpecMigrationErrorCode>().toEqualTypeOf<
      | "not_an_object"
      | "missing_version"
      | "invalid_version"
      | "future_version"
      | "step_failed"
      | "invalid_spec"
    >();
    expectTypeOf<SpecMigrationError["fromVersion"]>().toEqualTypeOf<
      number | undefined
    >();
    expectTypeOf<
      SpecMigrationError["currentVersion"]
    >().toEqualTypeOf<number>();
    expectTypeOf<SpecMigrationError>().toExtend<Error>();
  });
});
