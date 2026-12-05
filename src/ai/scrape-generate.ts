import {
  DEFAULT_TEMPLATE,
  scrapedStyleTokens,
  type ScrapedStyleChoice,
  type SiteSpec,
  type SiteTemplate,
} from "@/spec";
import type { ScrapedImage, SiteExtract } from "@/scrape";
import { DEFAULT_CLAUDE_MODEL, type ClaudeClient } from "./client";
import { DEFAULT_MAX_TOKENS, runForcedTool, type TokenUsage } from "./generate";
import {
  applyScrapedContent,
  storedSourceUrl,
  type SectionPictures,
} from "./scrape-apply";
import {
  planScrapedSite,
  scrapedContentSchema,
  type ScrapedContent,
  type ScrapePlan,
} from "./scrape-plan";
import { buildScrapeRequest, SCRAPE_TOOL_NAME } from "./scrape-prompt";

/**
 * A scraped site to written content (P7.3): the same forced tool call, Zod
 * check, repair and retry as the questionnaire path (`runForcedTool`), with
 * the plan and prompt of `scrape-plan.ts` and `scrape-prompt.ts`. Errors are
 * `AiGenerationError` (with the summed usage), or `ScrapeMappingError` when
 * the site has no text or the source address cannot be stored, before any
 * call. Library code only: no route calls it
 * until P7.10 (the import route; the address checks are P7.8).
 */

export interface ScrapeGenerateOptions {
  client: ClaudeClient;
  site: SiteExtract;
  /** The template whose section order and variants are used. Default `DEFAULT_TEMPLATE`. */
  template?: SiteTemplate;
  /**
   * Page addresses the new site must not take (P8.7b): Import Again passes
   * the stored blog's post, list and category pages.
   */
  reserved?: readonly string[];
  model?: string;
  maxTokens?: number;
  /** How many times an invalid answer is sent back. Default 2. */
  maxRepairs?: number;
  /** How many times a failed API call is retried. Default 2. */
  maxRetries?: number;
  /** First retry delay in ms (doubles each time). Default 1000. */
  retryDelayMs?: number;
  /** For tests: replaces the real wait. */
  sleep?: (ms: number) => Promise<void>;
}

export interface ScrapeGeneratedResult {
  content: ScrapedContent;
  plan: ScrapePlan;
  usage: TokenUsage;
  model: string;
  attempts: number;
}

export async function generateScrapedContent(
  options: ScrapeGenerateOptions,
): Promise<ScrapeGeneratedResult> {
  const plan = planScrapedSite(options.site, options.template, {
    ...(options.reserved ? { reserved: options.reserved } : {}),
  });
  const request = buildScrapeRequest(plan, {
    model: options.model ?? DEFAULT_CLAUDE_MODEL,
    maxTokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
  });
  const result = await runForcedTool({
    client: options.client,
    request,
    toolName: SCRAPE_TOOL_NAME,
    schema: scrapedContentSchema(plan),
    ...(options.maxRepairs === undefined
      ? {}
      : { maxRepairs: options.maxRepairs }),
    ...(options.maxRetries === undefined
      ? {}
      : { maxRetries: options.maxRetries }),
    ...(options.retryDelayMs === undefined
      ? {}
      : { retryDelayMs: options.retryDelayMs }),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
  return {
    content: result.data,
    plan,
    usage: result.usage,
    model: result.model,
    attempts: result.attempts,
  };
}

export interface MapScrapedSiteOptions extends ScrapeGenerateOptions {
  /**
   * The address the person asked to import, kept as `source.sourceUrl` for
   * importing again (P7.7). Checked before any AI call: one that cannot be
   * stored throws `ScrapeMappingError("invalid_url")`.
   */
  sourceUrl: string;
  /** Passed to the spec; the repository replaces `meta.id` on write. */
  siteId?: string;
  now?: Date;
  updatedBy: string;
  /**
   * The colours and fonts the person confirmed (P7.5). Checked with
   * `scrapedStyleChoiceSchema` before any AI call; a refused choice throws a
   * `ZodError`. Without it the template's tokens are used.
   */
  style?: ScrapedStyleChoice;
}

/**
 * The whole step: the plan, the AI text, and the text placed in a new spec,
 * with the confirmed colours and fonts as its tokens (P7.5). The result is a
 * valid `SiteSpec`, plus the warnings, the token usage for the cost log, and
 * the picture addresses (per section, and the logo) for P7.4.
 */
export async function mapScrapedSite(options: MapScrapedSiteOptions): Promise<{
  spec: SiteSpec;
  warnings: string[];
  pictures: SectionPictures[];
  logo: ScrapedImage | null;
  usage: TokenUsage;
  model: string;
  attempts: number;
}> {
  const template = options.template ?? DEFAULT_TEMPLATE;
  const sourceUrl = storedSourceUrl(options.sourceUrl);
  const tokens = options.style
    ? scrapedStyleTokens(options.style, template).tokens
    : undefined;
  const result = await generateScrapedContent({ ...options, template });
  const applied = applyScrapedContent(result, {
    sourceUrl,
    siteId: options.siteId ?? "pending",
    now: (options.now ?? new Date()).toISOString(),
    updatedBy: options.updatedBy,
    ...(tokens ? { tokens } : {}),
  });
  return {
    ...applied,
    usage: result.usage,
    model: result.model,
    attempts: result.attempts,
  };
}
