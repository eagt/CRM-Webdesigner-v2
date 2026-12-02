import { AiGenerationError, type TokenUsage } from "@/ai";
import { summarizeRewriteOf } from "@/ai/carry-over";
import { SLOTS } from "@/ai/content";
import type { SiteSpec } from "@/spec";
import { UsageError } from "../ai-usage-repository";
import { SiteRepositoryError } from "../sites";
import type { FailureCode, GenerationOutcome, SiteView } from "./types";

/** The pages and the sections the AI can rewrite, for the screen. Pure. */
export function siteView(
  siteId: string,
  version: number,
  spec: SiteSpec,
): SiteView {
  const writable = new Set<string>(SLOTS);
  const rewrite = summarizeRewriteOf(spec);
  return {
    siteId,
    version,
    ...(rewrite ? { rewrite } : {}),
    pages: spec.pages.map((page) => ({
      id: page.id,
      title: page.title,
      sections: page.sections
        .filter((section) => writable.has(section.type))
        .map((section) => ({ id: section.id, type: section.type })),
    })),
  };
}

/**
 * Whether a site has any text yet: a site that has only its saved answers has
 * pages with no sections (P3.15). Plain data in, a yes or no out, so the project
 * page and the Continue screen say the same thing.
 */
export function siteIsWritten(spec: SiteSpec): boolean {
  return spec.pages.some((page) => page.sections.length > 0);
}

/** A failure the flow itself found (not the AI and not the database). */
export class GenerationFailure extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode) {
    super(code);
    this.name = "GenerationFailure";
    this.code = code;
  }
}

/** What the step knows while it runs, so a failure can say it. */
export interface RunContext {
  /** The saved site as it is now, once known. */
  site?: SiteView;
  /** Tokens spent by calls that already answered. */
  usage?: TokenUsage;
}

function codeOf(error: unknown): FailureCode {
  if (error instanceof GenerationFailure) return error.code;
  if (error instanceof AiGenerationError) return error.code;
  if (error instanceof UsageError && error.code === "not_found")
    return "not_found";
  if (error instanceof SiteRepositoryError) {
    switch (error.code) {
      case "not_found":
        return "not_found";
      case "conflict":
        return "conflict";
      case "unreadable":
        return "unreadable";
      default:
        return "save_failed";
    }
  }
  return "unexpected";
}

/**
 * Any error becomes an outcome the browser can show. Only the code, the site
 * and the token count leave: never the message, the cause, a stack, an issue
 * list or anything from the API (a message can quote the request).
 */
export function outcomeFor(
  error: unknown,
  context: RunContext = {},
): GenerationOutcome {
  const code = codeOf(error);
  if (code === "unexpected" || code === "save_failed") {
    // For the server log only. Name and code, never the message.
    console.error(
      `[generation] ${code}:`,
      error instanceof Error ? error.name : typeof error,
    );
  }
  const usage =
    error instanceof AiGenerationError ? error.usage : context.usage;
  return {
    ok: false,
    code,
    ...(context.site ? { site: context.site } : {}),
    ...(usage && usage.calls > 0 ? { usage } : {}),
  };
}
