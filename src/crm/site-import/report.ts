import { AiGenerationError, ScrapeMappingError } from "@/ai";
import {
  DEFAULT_TIME_BUDGET_MS,
  ScrapeError,
  type CrawlResult,
  type SiteTextCheck,
  type SkippedPage,
} from "@/scrape";
import { SiteRepositoryError } from "../sites";
import { FAILURE, NOTES } from "./strings";

/**
 * What the person is told about an import (P7.7): why it failed, or which
 * parts of the site were not read. Pure; the words are in `strings.ts`.
 *
 * A failure is any error the import's steps throw: the address check
 * (`importAddress`, which also refuses a private address, P7.8), the crawl (`crawlSite`: the first page must be read),
 * the text check (`requireReadableText`), the mapping (`mapScrapedSite`:
 * no text, the AI). An HTTP error is told by what it means to the person:
 * not found, refused (a login or a block on automated readers), too many
 * requests, the site's own fault, or another error.
 */

export const IMPORT_FAILURE_CODES = [
  "invalid_url",
  "blocked",
  "not_found",
  "refused",
  "rate_limited",
  "server_error",
  "http_error",
  "not_html",
  "too_large",
  "timeout",
  "network",
  "needs_javascript",
  "unsafe_address",
  "too_many_redirects",
  // X.11: the address given is a legal page.
  "legal_page",
  "no_text",
  "ai_failed",
  // P7.10: the import route's own reasons (`ImportStop`).
  "invalid_request",
  "not_signed_in",
  "no_company",
  "no_company_client",
  "not_allowed",
  "ai_not_set_up",
  "limit_month",
  "limit_day",
  "limit_site",
  "busy",
  "save_failed",
  // P7.11: Import Again on a stored site.
  "site_not_found",
  "not_url_site",
  "conflict",
  "unknown",
] as const;

export type ImportFailureCode = (typeof IMPORT_FAILURE_CODES)[number];

function httpCode(status: number | undefined): ImportFailureCode {
  if (status === 404 || status === 410) return "not_found";
  if (status === 401 || status === 403) return "refused";
  if (status === 429) return "rate_limited";
  if (status !== undefined && status >= 500) return "server_error";
  return "http_error";
}

/**
 * A reason the import route itself stops (P7.10): the request, who is asking,
 * the AI settings, the organisation's limits (P3.7) or the save. The steps of
 * the import throw their own errors; this is for what the route decides.
 */
export class ImportStop extends Error {
  readonly code: ImportFailureCode;
  constructor(code: ImportFailureCode) {
    super(code);
    this.name = "ImportStop";
    this.code = code;
  }
}

export function importFailureCode(error: unknown): ImportFailureCode {
  if (error instanceof ImportStop) return error.code;
  if (error instanceof ScrapeError) {
    switch (error.kind) {
      case "invalid-url":
        return "invalid_url";
      case "blocked":
        return "blocked";
      case "http":
        return httpCode(error.status);
      case "not-html":
      case "not-image":
        return "not_html";
      case "too-large":
        return "too_large";
      case "timeout":
        return "timeout";
      case "network":
        return "network";
      case "needs-javascript":
        return "needs_javascript";
      case "unsafe-address":
        return "unsafe_address";
      case "too-many-redirects":
        return "too_many_redirects";
      case "legal-page":
        return "legal_page";
    }
  }
  if (error instanceof ScrapeMappingError) {
    return error.code === "no_text" ? "no_text" : "invalid_url";
  }
  if (error instanceof AiGenerationError) return "ai_failed";
  // P7.11: a stored site that is gone, or saved again meanwhile.
  if (error instanceof SiteRepositoryError) {
    if (error.code === "conflict") return "conflict";
    if (error.code === "not_found") return "site_not_found";
  }
  return "unknown";
}

export interface ImportFailure {
  code: ImportFailureCode;
  title: string;
  body: string;
}

/** The failure's code and the words that tell the person what happened and what to do. */
export function importFailure(error: unknown): ImportFailure {
  const code = importFailureCode(error);
  return { code, ...FAILURE[code] };
}

/** A page's path for a list (no origin or query), as the person knows it from the site. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

const MAX_LISTED = 5;

/** The most legal pages named: the client has to supply each one (X.11). */
const MAX_LEGAL_LISTED = 20;

/** "/a, /b and 3 more" */
function list(urls: readonly string[], max = MAX_LISTED): string {
  const paths = urls.map(pathOf);
  const shown = paths.slice(0, max).join(", ");
  const rest = paths.length - max;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

/**
 * Plain sentences about the parts of the site the crawl did not read: the
 * page or time limit that ended it, the legal pages left to the client
 * (X.11), the pages robots.txt kept out, the pages that timed out and the
 * pages that failed otherwise. Empty when the whole
 * site was read.
 */
export function crawlNotes(
  result: CrawlResult,
  options: { timeBudgetMs?: number } = {},
): string[] {
  const notes: string[] = [];
  const read = result.pages.length;
  if (result.stoppedBy === "pages") notes.push(NOTES.pageLimit(read));
  if (result.stoppedBy === "time") {
    const seconds = Math.round(
      (options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS) / 1000,
    );
    notes.push(NOTES.timeLimit(seconds, read));
  }
  const legal = result.skipped.filter((page) => page.reason === "legal");
  if (legal.length) {
    const urls = legal.map((page) => page.url);
    notes.push(NOTES.legal(urls.length, list(urls, MAX_LEGAL_LISTED)));
  }
  const robots: string[] = [];
  const timedOut: string[] = [];
  const failed: string[] = [];
  for (const page of result.skipped) {
    if (page.reason === "legal") continue;
    groupOf(page, robots, timedOut, failed).push(page.url);
  }
  if (robots.length) notes.push(NOTES.robots(robots.length, list(robots)));
  if (timedOut.length) {
    notes.push(NOTES.timedOut(timedOut.length, list(timedOut)));
  }
  if (failed.length) notes.push(NOTES.failed(failed.length, list(failed)));
  return notes;
}

function groupOf(
  page: SkippedPage,
  robots: string[],
  timedOut: string[],
  failed: string[],
): string[] {
  if (page.reason === "robots") return robots;
  return page.error?.kind === "timeout" ? timedOut : failed;
}

/**
 * Plain sentences from the text check (`checkSiteText`): the pages that seem
 * to be written by JavaScript, when the site still had text elsewhere, and a
 * site with little text. A short page on a site with text is not mentioned
 * (a contact page is often short). A site that needs JavaScript is a failure
 * (`requireReadableText`), not a note.
 */
export function textNotes(check: SiteTextCheck): string[] {
  if (check.status === "little-text") return [NOTES.littleText];
  if (check.status !== "ok") return [];
  const scripted = check.pages
    .filter((page) => page.status === "needs-javascript")
    .map((page) => page.url);
  return scripted.length
    ? [NOTES.javascriptPages(scripted.length, list(scripted))]
    : [];
}
