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
    expectTypeOf<SectionOf<"blogPost">["content"]>().toEqualTypeOf<
      Record<string, never>
    >();
    expectTypeOf<SectionOf<"custom">["content"]["blocks"]>().toEqualTypeOf<
      []
    >();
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
});
