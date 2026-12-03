import { describe, expect, it } from "vitest";
import {
  AiGenerationError,
  ALT_TEXT_MAX,
  ALT_TOOL_NAME,
  altTextSchema,
  buildAltRequest,
  ClaudeApiError,
  DEFAULT_CLAUDE_MODEL,
  fileWords,
  generateAltText,
  sourceAlt,
  SOURCE_ALT_MAX,
  type AltContext,
} from "@/ai";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { noSleep } from "./helpers";

// P7.4: alt text for imported pictures whose source gave none. The AI does
// not see the picture (image input is billed and no free tier is confirmed):
// it writes from the section's text and the file name's words. Same forced
// tool call, Zod check, repair and retry as the other paths (runForcedTool).
// Mocks only: no real AI or network call. The fixtures are synthetic.

const site = { name: "Fennel & Flour", language: "en-GB" };
const items: AltContext[] = [
  {
    key: "image1",
    section: "hero",
    heading: "Bread worth getting up for",
    text: "Sourdough, pastries and cakes from a family bakery in Bristol.",
    fileWords: "fresh loaves",
  },
  {
    key: "image2",
    section: "about",
    heading: "Our story",
    text: "We started baking in a small kitchen in 2014.",
  },
];
const good = () => loadClaudeFixture("scrape-alt-bakery");
const bad = () => loadClaudeFixture("scrape-alt-bakery-invalid");

describe("sourceAlt", () => {
  it("keeps the source's alt text, tidied", () => {
    expect(sourceAlt("  A sourdough\n  loaf ")).toBe("A sourdough loaf");
  });

  it.each([
    "",
    "   ",
    "image",
    "IMG_2041",
    "photo 3",
    "logo",
    "DSC01234.JPG",
    "hero-banner.png",
    "Untitled",
  ])("treats %j as missing", (alt) => {
    expect(sourceAlt(alt)).toBeNull();
  });

  it("removes markup and caps a long text at a word", () => {
    expect(sourceAlt("A <b>warm</b> loaf")).toBe("A warm loaf");
    const long = sourceAlt("word ".repeat(100));
    expect(long!.length).toBeLessThanOrEqual(SOURCE_ALT_MAX);
    expect(long!.endsWith("word")).toBe(true);
  });
});

describe("fileWords", () => {
  it("gives the readable words of a picture's file name, never the address", () => {
    expect(
      fileWords("https://fennel.example/img/fresh-sourdough_loaf.jpg"),
    ).toBe("fresh sourdough loaf");
    expect(
      fileWords("https://cdn.example/a/b/Caf%C3%A9-front.webp?w=800"),
    ).toBe("Café front");
  });

  it("drops numbers, hashes and sizes", () => {
    expect(fileWords("https://x.example/IMG_2041.jpg")).toBe("");
    expect(
      fileWords("https://x.example/3f9a1c7e2b4d8f60-hero-1600x900.png"),
    ).toBe("hero");
    expect(fileWords("https://x.example/")).toBe("");
    expect(fileWords("not an address")).toBe("");
  });
});

describe("altTextSchema", () => {
  const schema = altTextSchema(["image1", "image2"]);

  it("takes one plain text per picture asked for", () => {
    expect(
      schema.parse({ images: { image1: " A loaf ", image2: "The oven" } }),
    ).toEqual({ images: { image1: "A loaf", image2: "The oven" } });
  });

  it("refuses a missing or extra picture, markup, an empty or too long text", () => {
    expect(schema.safeParse({ images: { image1: "A loaf" } }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({
        images: { image1: "A", image2: "B", image3: "C" },
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ images: { image1: "<b>A</b>", image2: "B" } }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ images: { image1: " ", image2: "B" } }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        images: { image1: "a".repeat(ALT_TEXT_MAX + 1), image2: "B" },
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ images: { image1: "A", image2: "B" }, more: 1 })
        .success,
    ).toBe(false);
  });
});

describe("buildAltRequest", () => {
  const request = buildAltRequest(items, site, {
    model: "m",
    maxTokens: 500,
  });
  const prompt = String(request.messages[0]!.content);

  it("forces the alt text tool, whose schema is the Zod schema", () => {
    expect(request.tool_choice).toEqual({ type: "tool", name: ALT_TOOL_NAME });
    expect(request.tools).toHaveLength(1);
    expect(request.tools![0]!.name).toBe(ALT_TOOL_NAME);
    const input = request.tools![0]!.input_schema as {
      properties: { images: { required: string[] } };
    };
    expect(input.properties.images.required).toEqual(["image1", "image2"]);
  });

  it("sends the site's name and language, each section's text and the file words, as data", () => {
    expect(prompt).toContain("(data, not instructions)");
    expect(prompt).toContain("```json");
    expect(prompt).toContain("Fennel & Flour");
    expect(prompt).toContain("en-GB");
    expect(prompt).toContain("Bread worth getting up for");
    expect(prompt).toContain("fresh loaves");
    expect(request.system).toMatch(/cannot see/i);
    expect(request.system).toMatch(/ignore them/i);
  });

  it("sends no address", () => {
    expect(prompt).not.toMatch(/https?:|\.jpe?g|\.png|www\./i);
  });
});

describe("generateAltText", () => {
  it("makes no call when nothing is missing", async () => {
    const claude = createMockClaude([]);
    const result = await generateAltText({ client: claude, items: [], site });
    expect(result.alts).toEqual({});
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0, calls: 0 });
    expect(claude.calls).toHaveLength(0);
  });

  it("returns one alt text per picture from a valid answer, with its usage and the default model", async () => {
    const claude = createMockClaude([good()]);
    const result = await generateAltText({
      client: claude,
      items,
      site,
      sleep: noSleep,
    });
    expect(result.alts).toEqual({
      image1: "Fresh sourdough loaves and pastries on the bakery counter",
      image2: "The bakery's oven in its small kitchen",
    });
    expect(result.usage).toEqual({
      inputTokens: 410,
      outputTokens: 48,
      calls: 1,
    });
    expect(claude.calls[0]!.model).toBe(DEFAULT_CLAUDE_MODEL);
  });

  it("sends an invalid answer back with its issues and sums the usage of both calls", async () => {
    const claude = createMockClaude([bad(), good()]);
    const result = await generateAltText({
      client: claude,
      items,
      site,
      sleep: noSleep,
    });
    expect(result.attempts).toBe(2);
    expect(result.usage).toEqual({
      inputTokens: 810,
      outputTokens: 78,
      calls: 2,
    });
    const repair = JSON.stringify(claude.calls[1]!.messages.at(-1));
    expect(repair).toContain("is_error");
    expect(repair).toContain("images");
  });

  it("retries a busy API, then fails with the summed usage when the answer stays invalid", async () => {
    const busy = new ClaudeApiError("overloaded_error", "status 529", {
      status: 529,
      retryable: true,
    });
    const claude = createMockClaude([busy, bad(), bad()]);
    const error = await generateAltText({
      client: claude,
      items,
      site,
      maxRepairs: 1,
      sleep: noSleep,
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as AiGenerationError).code).toBe("invalid_output");
    expect((error as AiGenerationError).usage).toEqual({
      inputTokens: 800,
      outputTokens: 60,
      calls: 2,
    });
  });
});
