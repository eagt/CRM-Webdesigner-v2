import { describe, expect, it, vi } from "vitest";
import {
  AiGenerationError,
  ClaudeApiError,
  DEFAULT_CLAUDE_MODEL,
  generateScrapedContent,
  mapScrapedSite,
  SCRAPE_TOOL_NAME,
  ScrapeMappingError,
} from "@/ai";
import {
  DEFAULT_TEMPLATE,
  scrapedStyleTokens,
  siteSpecSchema,
  templateTokens,
} from "@/spec";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { noSleep } from "./helpers";
import { bakerySite, ORIGIN, siteOf } from "./scrape-helpers";

// P7.3: the same forced tool call, repair and retry as the questionnaire path
// (generate.ts), with mocks only: no real AI or network call.

const good = () => loadClaudeFixture("scrape-mapping-bakery");
const bad = () => loadClaudeFixture("scrape-mapping-bakery-invalid");
const overloaded = (retryAfterMs?: number) =>
  new ClaudeApiError("overloaded_error", "status 529", {
    status: 529,
    retryable: true,
    ...(retryAfterMs ? { retryAfterMs } : {}),
  });

async function rejection<T extends Error>(
  promise: Promise<unknown>,
  type: new (...args: never[]) => T,
): Promise<T> {
  const error = await promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(type);
  return error as T;
}

describe("generateScrapedContent", () => {
  it("makes one call when the answer is valid, with the recorded usage and the default model", async () => {
    const claude = createMockClaude([good()]);
    const result = await generateScrapedContent({
      client: claude,
      site: bakerySite(),
      sleep: noSleep,
    });
    expect(result.attempts).toBe(1);
    expect(result.usage).toEqual({
      inputTokens: 1430,
      outputTokens: 512,
      calls: 1,
    });
    expect(result.content.siteName).toBe("Fennel & Flour");
    expect(result.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(claude.calls[0]!.tool_choice).toEqual({
      type: "tool",
      name: SCRAPE_TOOL_NAME,
    });
    expect(claude.remaining()).toBe(0);
  });

  it("sends an invalid answer back with its issues and accepts the repair, summing the usage", async () => {
    const claude = createMockClaude([bad(), good()]);
    const result = await generateScrapedContent({
      client: claude,
      site: bakerySite(),
      sleep: noSleep,
    });
    expect(result.attempts).toBe(2);
    expect(result.usage).toEqual({
      inputTokens: 2860,
      outputTokens: 1010,
      calls: 2,
    });
    const repair = claude.calls[1]!.messages;
    expect(repair).toHaveLength(3);
    expect(repair[1]!.role).toBe("assistant");
    const reply = repair[2]!.content as {
      type: string;
      is_error: boolean;
      content: string;
    }[];
    expect(reply[0]).toMatchObject({ type: "tool_result", is_error: true });
    expect(reply[0]!.content).toMatch(/about\.body/);
    expect(reply[0]!.content).toMatch(/services\.items/);
    expect(reply[0]!.content).toMatch(/pricing/);
    expect(reply[0]!.content).toContain(SCRAPE_TOOL_NAME);
  });

  it("gives up after the repairs run out, with the issues and every call's usage", async () => {
    const claude = createMockClaude([bad(), bad()]);
    const error = await rejection(
      generateScrapedContent({
        client: claude,
        site: bakerySite(),
        maxRepairs: 1,
        sleep: noSleep,
      }),
      AiGenerationError,
    );
    expect(error.code).toBe("invalid_output");
    expect(error.issues.length).toBeGreaterThan(0);
    expect(error.usage).toEqual({
      inputTokens: 2860,
      outputTokens: 996,
      calls: 2,
    });
  });

  it("retries a retryable API error after the server's wait, then succeeds", async () => {
    const claude = createMockClaude([overloaded(1500), good()]);
    const sleep = vi.fn(noSleep);
    const result = await generateScrapedContent({
      client: claude,
      site: bakerySite(),
      sleep,
    });
    expect(sleep).toHaveBeenCalledWith(1500);
    expect(result.usage.calls).toBe(1);
    expect(claude.calls).toHaveLength(2);
  });

  it("stops with api_error when retries run out", async () => {
    const claude = createMockClaude([overloaded(), overloaded()]);
    const error = await rejection(
      generateScrapedContent({
        client: claude,
        site: bakerySite(),
        maxRetries: 1,
        sleep: noSleep,
      }),
      AiGenerationError,
    );
    expect(error.code).toBe("api_error");
    expect(error.usage.calls).toBe(0);
  });

  it("makes no call at all for a site with no text", async () => {
    const claude = createMockClaude([]);
    await rejection(
      generateScrapedContent({
        client: claude,
        site: siteOf({ "/": "<html><body></body></html>" }),
      }),
      ScrapeMappingError,
    );
    expect(claude.calls).toHaveLength(0);
  });
});

describe("mapScrapedSite", () => {
  it("is the whole step: a valid spec, the warnings, the usage and the picture addresses for P7.4", async () => {
    const claude = createMockClaude([good()]);
    const result = await mapScrapedSite({
      client: claude,
      site: bakerySite(),
      sourceUrl: `${ORIGIN}/`,
      updatedBy: "user_1",
      now: new Date("2026-12-03T10:00:00Z"),
      sleep: noSleep,
    });
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    expect(result.spec.design.template).toBe(DEFAULT_TEMPLATE.id);
    expect(result.usage.calls).toBe(1);
    expect(result.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(result.attempts).toBe(1);
    expect(result.warnings).toEqual([]);
    expect(result.pictures).toEqual([
      {
        sectionId: "sec_home_hero",
        images: [{ src: `${ORIGIN}/img/loaf.jpg`, alt: "A sourdough loaf" }],
      },
      {
        sectionId: "sec_about_about",
        images: [{ src: `${ORIGIN}/img/oven.jpg`, alt: "The oven" }],
      },
    ]);
    expect(result.logo).toEqual({
      src: `${ORIGIN}/img/logo.png`,
      alt: "Fennel & Flour logo",
    });
  });

  it("keeps the template's tokens when no colours and fonts were confirmed", async () => {
    const result = await mapScrapedSite({
      client: createMockClaude([good()]),
      site: bakerySite(),
      sourceUrl: `${ORIGIN}/`,
      updatedBy: "user_1",
      sleep: noSleep,
    });
    expect(result.spec.design.tokens).toEqual(templateTokens(DEFAULT_TEMPLATE));
  });

  // P7.5: the confirmed colours and fonts become the spec's tokens.
  it("uses the confirmed colours and fonts, contrast-adjusted", async () => {
    const style = {
      brandColor: "#facc15",
      headingFont: "Playfair Display",
      bodyFont: "Source Sans 3",
    };
    const result = await mapScrapedSite({
      client: createMockClaude([good()]),
      site: bakerySite(),
      sourceUrl: `${ORIGIN}/`,
      updatedBy: "user_1",
      sleep: noSleep,
      style,
    });
    expect(result.spec.design.tokens).toEqual(scrapedStyleTokens(style).tokens);
    expect(result.spec.design.tokens.colors.primary).not.toBe("#facc15");
    expect(result.spec.design.tokens.fonts.heading.family).toBe(
      "Playfair Display",
    );
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  // P7.7: a bad address is refused before anything is billed.
  it("refuses an address with a login before any AI call", async () => {
    const claude = createMockClaude([good()]);
    await expect(
      mapScrapedSite({
        client: claude,
        site: bakerySite(),
        sourceUrl: "https://user:secret@fennel.example/",
        updatedBy: "user_1",
        sleep: noSleep,
      }),
    ).rejects.toMatchObject({
      name: "ScrapeMappingError",
      code: "invalid_url",
    });
    expect(claude.calls).toHaveLength(0);
  });

  it("refuses a confirmed choice with an unlisted font before any AI call", async () => {
    const claude = createMockClaude([good()]);
    await expect(
      mapScrapedSite({
        client: claude,
        site: bakerySite(),
        sourceUrl: `${ORIGIN}/`,
        updatedBy: "user_1",
        sleep: noSleep,
        style: {
          brandColor: null,
          headingFont: "Open Sans",
          bodyFont: "Inter",
        },
      }),
    ).rejects.toThrow();
    expect(claude.calls).toHaveLength(0);
  });
});
