import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  AiGenerationError,
  mapScrapedSite,
  type ClaudeClient,
  type TokenUsage,
} from "@/ai";
import {
  checkSiteText,
  clipExtract,
  crawlSite,
  createFetchScraper,
  DEFAULT_TIME_BUDGET_MS,
  extractSite,
  fetchRobots,
  fetchStylesheets,
  importAddress,
  requireReadableText,
  siteExtractSchema,
  type NetworkOptions,
  type SiteExtract,
} from "@/scrape";
import { DEFAULT_TEMPLATE, scrapedStyleChoiceSchema } from "@/spec";
import type { Database } from "@/types/database.types";
import type { LimitReason } from "../ai-limits";
import { finishAiCall, reserveAiCall } from "../ai-usage-repository";
import type { GenerationActor } from "../generation/actor";
import { mayStartWriting } from "../generation/permission";
import {
  discardImportedMedia,
  importScrapedMedia,
  supabaseMediaStore,
  type MediaStore,
} from "../media/import";
import { uploadLimitBytes } from "../media/limits";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { createSite } from "../site-repository";
import { withDeadline } from "./deadline";
import {
  crawlNotes,
  ImportStop,
  importFailure,
  textNotes,
  type ImportFailureCode,
} from "./report";
import { NOTES, SUMMARY } from "./strings";
import type { ImportOutcome, ReadOutcome } from "./types";

/**
 * The server steps of the site import (P7.10). Two requests, because the
 * person confirms the colours and fonts in between (P7.5):
 *
 * 1. `readSite`: who may (admin, or team on the project; never a client),
 *    then `importAddress` → `crawlSite` → `fetchStylesheets` → `extractSite`
 *    → `checkSiteText` + `requireReadableText`. No AI and nothing stored. The
 *    extract goes to the browser, cut to fit one request (`clipExtract`, then
 *    later pages dropped past `MAX_EXTRACT_BYTES`).
 * 2. `importSite`: the extract comes back with the confirmed style and is
 *    checked again (`siteExtractSchema`: it is user input now). Who may, the
 *    AI, the address, then the organisation's limits (P3.7: one request of
 *    kind `create`, reserved before anything is billed), then
 *    `mapScrapedSite` → `importScrapedMedia` (the person's own client, so the
 *    storage policies decide) → `createSite` (version 1), and the usage log.
 *    A failed save removes the pictures stored for it (`discardImportedMedia`).
 *
 * Both return an outcome in plain words and never throw. Every request to the
 * site goes through the guard of P7.8: `network` is left out in the app (the
 * pinned fetch and the machine's DNS); tests and the e2e pass a fake.
 *
 * Time: the page's `maxDuration` is 300 s, the most Vercel Hobby allows.
 * Reading is bounded by the crawl (60 s, plus one page's 10 s) and the
 * stylesheets (5 of 5 s). Importing gives the AI a deadline
 * (`AI_MAPPING_BUDGET_MS` for the mapping, `AI_BUDGET_MS` for everything),
 * the pictures have their own 45 s, and the save is one call.
 */

/** Under Next's 1 MB limit for a server action's request, with the rest of it. */
export const MAX_EXTRACT_BYTES = 600_000;
/** From the start of `importSite`: the mapping's AI calls end by then. */
export const AI_MAPPING_BUDGET_MS = 180_000;
/** From the start of `importSite`: every AI call (the alt text too) ends by then. */
export const AI_BUDGET_MS = 250_000;
/** The address field: an address longer than a browser takes is not one. */
const MAX_ADDRESS = 2_048;

export interface ImportDeps {
  /** From `resolveGenerationActor()`; `null`: nobody may import. */
  actor: GenerationActor | null;
  /**
   * The signed-in person's own client (`createSessionClient`), for storage:
   * the bucket's policies then decide who may write (admin and team).
   */
  personDb: SupabaseClient<Database> | null;
  /** The organisation's AI (`resolveAiClient`); `null`: not set up. */
  ai: { client: ClaudeClient; model?: string } | null;
  /** `NEXT_PUBLIC_SUPABASE_URL`, for the stored pictures' addresses. */
  apiUrl: string | null;
  /** Leave out in the app. Tests and the e2e: a fake `fetch` with a fake resolver. */
  network?: NetworkOptions;
  /** For tests: instead of the media bucket. */
  store?: MediaStore;
  /** For tests: milliseconds, for the deadlines and the time budgets. */
  clock?: () => number;
  /** For tests: the time stamped on the spec and the usage log. */
  now?: Date;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const readRequestSchema = z.strictObject({
  address: z.string().max(MAX_ADDRESS),
});

const importRequestSchema = z.strictObject({
  address: z.string().max(MAX_ADDRESS),
  site: siteExtractSchema,
  style: scrapedStyleChoiceSchema,
});

export const LIMIT_CODE: Record<LimitReason, ImportFailureCode> = {
  month: "limit_month",
  day: "limit_day",
  site_hour: "limit_site",
  busy: "busy",
};

export function failed(error: unknown): {
  ok: false;
  failure: ReturnType<typeof importFailure>;
} {
  const failure = importFailure(error);
  if (failure.code === "unknown") {
    // For the server log only: the name, never the message (it can quote the site).
    console.error(
      "[site-import] unknown:",
      error instanceof Error ? error.name : typeof error,
    );
  }
  return { ok: false, failure };
}

export const stop = (code: ImportFailureCode) => failed(new ImportStop(code));

function mayImport(actor: GenerationActor): Promise<boolean> {
  return mayStartWriting(actor.db, {
    organisationId: actor.organisationId,
    projectId: actor.projectId,
    userId: actor.authorId,
  });
}

const bytesOf = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * The extract as it can travel to the browser and back: within the schema's
 * limits, and under `MAX_EXTRACT_BYTES`, dropping pages from the end (the home
 * page stays: it holds the hero, the menu and the logo). `dropped` is how many.
 */
export function fitExtract(site: SiteExtract): {
  site: SiteExtract;
  dropped: number;
} {
  const clipped = clipExtract(site);
  let pages = clipped.pages;
  while (
    pages.length > 1 &&
    bytesOf({ ...clipped, pages }) > MAX_EXTRACT_BYTES
  ) {
    pages = pages.slice(0, -1);
  }
  return {
    site: { ...clipped, pages },
    dropped: clipped.pages.length - pages.length,
  };
}

/**
 * Read the site at `address` (the reading part of step 1, P7.10; P7.11 reads a
 * stored address with it too). Throws; the caller turns it into an outcome.
 */
export async function readAt(
  deps: ImportDeps,
  address: string,
): Promise<Extract<ReadOutcome, { ok: true }>> {
  const url = importAddress(address);
  const network = deps.network ?? {};
  const crawl = await crawlSite(url.href, {
    scraper: createFetchScraper(network),
    robots: (origin) => fetchRobots(origin, network),
    ...(deps.clock ? { now: deps.clock } : {}),
  });
  const stylesheets = await fetchStylesheets(crawl.pages[0]!, network);
  const site = extractSite(crawl.pages, stylesheets);
  const check = checkSiteText(crawl.pages, site);
  // A site written by JavaScript stops here, before any AI call (P7.7).
  requireReadableText(check);
  const fitted = fitExtract(site);
  return {
    ok: true,
    address: url.href,
    site: fitted.site,
    notes: [
      ...crawlNotes(crawl, { timeBudgetMs: DEFAULT_TIME_BUDGET_MS }),
      ...textNotes(check),
      ...(fitted.dropped > 0 ? [NOTES.tooLong(fitted.dropped)] : []),
    ],
  };
}

/** Step 1: read the site. No AI call, nothing stored. */
export async function readSite(
  deps: ImportDeps,
  input: unknown,
): Promise<ReadOutcome> {
  const parsed = readRequestSchema.safeParse(input);
  if (!parsed.success) return stop("invalid_request");
  const { actor } = deps;
  if (!actor) return stop("not_signed_in");
  try {
    if (!(await mayImport(actor))) return stop("not_allowed");
    // A site that could not be written is not worth reading.
    if (!deps.ai) return stop("ai_not_set_up");

    return await readAt(deps, parsed.data.address);
  } catch (error) {
    return failed(error);
  }
}

export const addUsage = (to: TokenUsage, from: TokenUsage) => {
  to.inputTokens += from.inputTokens;
  to.outputTokens += from.outputTokens;
  to.calls += from.calls;
};

/** Step 2: write the site from what was read and the confirmed style, and save it. */
export async function importSite(
  deps: ImportDeps,
  input: unknown,
): Promise<ImportOutcome> {
  const parsed = importRequestSchema.safeParse(input);
  if (!parsed.success) return stop("invalid_request");
  const { actor, ai, personDb } = deps;
  if (!actor || !personDb) return stop("not_signed_in");

  let reservation: string;
  let url: URL;
  let store: MediaStore;
  let limitBytes: number;
  try {
    if (!(await mayImport(actor))) return stop("not_allowed");
    if (!ai) return stop("ai_not_set_up");
    url = importAddress(parsed.data.address);
    if (deps.store) store = deps.store;
    else if (deps.apiUrl) {
      store = supabaseMediaStore(personDb, actor.organisationId, deps.apiUrl);
    } else throw new Error("No storage address");
    const { limits } = await getOrganisationSettings(
      actor.db,
      actor.organisationId,
    );
    limitBytes = uploadLimitBytes(limits.maxUploadMb);
    const reserved = await reserveAiCall(actor.db, {
      organisationId: actor.organisationId,
      projectId: actor.projectId,
      authorId: actor.authorId,
      kind: "create",
      limits,
      now: deps.now ?? new Date(),
    });
    if (!reserved.ok) return stop(LIMIT_CODE[reserved.reason]);
    reservation = reserved.id;
  } catch (error) {
    return failed(error);
  }

  const clock = deps.clock ?? Date.now;
  const started = clock();
  const spent: TokenUsage = { inputTokens: 0, outputTokens: 0, calls: 0 };
  let siteId: string | undefined;
  const retry = {
    ...(deps.retryDelayMs === undefined
      ? {}
      : { retryDelayMs: deps.retryDelayMs }),
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  };
  try {
    const { site, style } = parsed.data;
    const mapped = await mapScrapedSite({
      client: withDeadline(ai.client, started + AI_MAPPING_BUDGET_MS, clock),
      ...(ai.model ? { model: ai.model } : {}),
      site,
      template: DEFAULT_TEMPLATE,
      sourceUrl: url.href,
      updatedBy: actor.authorId,
      style,
      ...(deps.now ? { now: deps.now } : {}),
      ...retry,
    });
    addUsage(spent, mapped.usage);

    const media = await importScrapedMedia({
      organisationId: actor.organisationId,
      store,
      limitBytes,
      ...(deps.network ?? {}),
      ai: {
        client: withDeadline(ai.client, started + AI_BUDGET_MS, clock),
        ...(ai.model ? { model: ai.model } : {}),
        ...retry,
      },
      spec: mapped.spec,
      pictures: mapped.pictures,
      logo: mapped.logo,
      now: clock,
    });
    addUsage(spent, media.usage);

    let saved;
    try {
      saved = await createSite(actor.db, {
        organisationId: actor.organisationId,
        projectId: actor.projectId,
        spec: media.spec,
        authorId: actor.authorId,
        changeSummary: SUMMARY.imported(url.hostname),
      });
    } catch (error) {
      console.error(
        "[site-import] save_failed:",
        error instanceof Error ? error.name : typeof error,
      );
      const { left } = await discardImportedMedia(store, media.stored);
      if (left.length > 0) {
        console.error(`[site-import] files_left: ${left.length}`);
      }
      throw new ImportStop("save_failed");
    }
    siteId = saved.id;
    return {
      ok: true,
      siteId: saved.id,
      version: saved.current.version,
      notes: [
        ...mapped.warnings,
        ...media.warnings,
        ...(media.skipped.length > 0
          ? [NOTES.picturesSkipped(media.skipped.length)]
          : []),
      ],
      usage: { ...spent },
    };
  } catch (error) {
    if (error instanceof AiGenerationError) addUsage(spent, error.usage);
    return {
      ...failed(error),
      ...(spent.calls > 0 ? { usage: { ...spent } } : {}),
    };
  } finally {
    try {
      await finishAiCall(actor.db, {
        id: reservation,
        usage: spent,
        ...(siteId ? { siteId } : {}),
        now: deps.now ?? new Date(),
      });
    } catch (error) {
      // The row keeps counting its estimate, which is the safe side.
      console.error(
        "[site-import] usage_not_logged:",
        error instanceof Error ? error.name : typeof error,
      );
    }
  }
}
