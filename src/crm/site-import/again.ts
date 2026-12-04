import { z } from "zod";
import {
  AiGenerationError,
  carryOverTeamWork,
  mapScrapedSite,
  type TokenUsage,
} from "@/ai";
import { notKeptWarning } from "../generation/strings";
import { siteExtractSchema } from "@/scrape";
import {
  DEFAULT_TEMPLATE,
  findTemplate,
  readSourceUrl,
  siteSpecSchema,
  type Redirect,
  type SiteSpec,
} from "@/spec";
import { finishAiCall, reserveAiCall } from "../ai-usage-repository";
import type { GenerationActor } from "../generation/actor";
import { mayStartWriting } from "../generation/permission";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { getSite, saveSite } from "../site-repository";
import type { Site } from "../sites";
import { withDeadline } from "./deadline";
import { ImportStop } from "./report";
import {
  addUsage,
  AI_MAPPING_BUDGET_MS,
  failed,
  LIMIT_CODE,
  readAt,
  stop,
  type ImportDeps,
} from "./run";
import { NOTES, SUMMARY } from "./strings";
import type { ImportAgainOutcome, ReadAgainOutcome } from "./types";

/**
 * "Import Again" on a site made from a URL (P7.11). Two server steps, as the
 * first import (P7.10), with no confirm step between them: the design is kept.
 *
 * 1. `readSiteAgain`: the site (in the actor's organisation), who may write it
 *    (`mayStartWriting` for the SITE's project: admin or team on it, never a
 *    client), the AI set up, then the stored address
 *    (`readSourceUrl(spec.source)`) read exactly as the first import reads one
 *    (`readAt`). No AI, nothing stored.
 * 2. `importSiteAgain`: the extract comes back and is checked again; the site
 *    must still be at `baseVersion` (else `conflict`, before any billed call);
 *    the limits (P3.7: kind `all` on this site, so the site's hourly limit
 *    counts it) are reserved; `mapScrapedSite` writes the text with the site's
 *    template; `carryOverTeamWork` (P4.12) keeps the team's work; `saveSite`
 *    saves the next version on `baseVersion` (a save lost to a race is a
 *    `conflict`, and the tokens are still logged).
 *
 * What a re-import keeps and replaces (decided in P7.11):
 * - Replaced: the pages' text and layout, the navigation and the SEO
 *   description, from the site read again.
 * - Kept: the design tokens and template (the team may have changed them; the
 *   colours are not read again, so there is no confirm step), the source, the
 *   media library and every section's pictures, hidden sections and sections
 *   added by hand (`carryOverTeamWork`).
 * - Pictures: none are copied again (`NOTES.picturesKept`). The library holds
 *   the first import's pictures and the team's, and the time budget stays
 *   inside one function call.
 * - Redirects: the stored ones are kept as they are (the team may have edited
 *   them); a redirect read again is added only for an old address that has
 *   none yet and is not a page of the site.
 */

const readAgainSchema = z.strictObject({ siteId: z.uuid() });

const importAgainSchema = z.strictObject({
  siteId: z.uuid(),
  baseVersion: z.number().int().positive(),
  site: siteExtractSchema,
});

/** The stored site, if the actor may write it; otherwise an `ImportStop`. */
async function writableSite(
  actor: GenerationActor,
  siteId: string,
): Promise<{ site: Site; sourceUrl: string }> {
  const site = await getSite(actor.db, {
    organisationId: actor.organisationId,
    siteId,
  });
  const may = await mayStartWriting(actor.db, {
    organisationId: actor.organisationId,
    projectId: site.projectId,
    userId: actor.authorId,
  });
  if (!may) throw new ImportStop("not_allowed");
  const sourceUrl = readSourceUrl(site.current.spec.source);
  if (!sourceUrl) throw new ImportStop("not_url_site");
  return { site, sourceUrl };
}

/** Step 1: read the stored address again. No AI call, nothing stored. */
export async function readSiteAgain(
  deps: ImportDeps,
  input: unknown,
): Promise<ReadAgainOutcome> {
  const parsed = readAgainSchema.safeParse(input);
  if (!parsed.success) return stop("invalid_request");
  const { actor } = deps;
  if (!actor) return stop("not_signed_in");
  try {
    const { sourceUrl } = await writableSite(actor, parsed.data.siteId);
    if (!deps.ai) return stop("ai_not_set_up");
    return await readAt(deps, sourceUrl);
  } catch (error) {
    return failed(error);
  }
}

const pathKey = (path: string) => path.toLowerCase();

/** The stored redirects, plus the ones read again for old addresses not yet covered. */
export function mergeRedirects(
  stored: SiteSpec,
  fresh: readonly Redirect[],
): Redirect[] {
  const taken = new Set([
    ...stored.redirects.map((r) => pathKey(r.from)),
    ...stored.pages.map((p) => pathKey(`/${p.slug}`)),
  ]);
  const added: Redirect[] = [];
  for (const redirect of fresh) {
    const key = pathKey(redirect.from);
    if (taken.has(key)) continue;
    taken.add(key);
    added.push(redirect);
  }
  return [...stored.redirects, ...added];
}

/** Step 2: write the site again from what step 1 read, keep the team's work, save. */
export async function importSiteAgain(
  deps: ImportDeps,
  input: unknown,
): Promise<ImportAgainOutcome> {
  const parsed = importAgainSchema.safeParse(input);
  if (!parsed.success) return stop("invalid_request");
  const { actor, ai } = deps;
  if (!actor) return stop("not_signed_in");
  const { siteId, baseVersion } = parsed.data;

  let reservation: string;
  let site: Site;
  let url: URL;
  try {
    const found = await writableSite(actor, siteId);
    site = found.site;
    if (!ai) return stop("ai_not_set_up");
    url = new URL(found.sourceUrl);
    if (site.current.version !== baseVersion) return stop("conflict");
    const { limits } = await getOrganisationSettings(
      actor.db,
      actor.organisationId,
    );
    const reserved = await reserveAiCall(actor.db, {
      organisationId: actor.organisationId,
      projectId: site.projectId,
      siteId,
      authorId: actor.authorId,
      kind: "all",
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
  try {
    const stored = site.current.spec;
    const mapped = await mapScrapedSite({
      client: withDeadline(ai.client, started + AI_MAPPING_BUDGET_MS, clock),
      ...(ai.model ? { model: ai.model } : {}),
      site: parsed.data.site,
      template: findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE,
      sourceUrl: url.href,
      siteId,
      updatedBy: actor.authorId,
      ...(deps.now ? { now: deps.now } : {}),
      ...(deps.retryDelayMs === undefined
        ? {}
        : { retryDelayMs: deps.retryDelayMs }),
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
    });
    addUsage(spent, mapped.usage);

    const carried = carryOverTeamWork(stored, mapped.spec);
    const merged = siteSpecSchema.safeParse({
      ...carried.spec,
      redirects: mergeRedirects(carried.spec, mapped.spec.redirects),
    });
    const spec = merged.success ? merged.data : carried.spec;

    const saved = await saveSite(actor.db, {
      organisationId: actor.organisationId,
      siteId,
      baseVersion,
      authorId: actor.authorId,
      spec,
      changeSummary: SUMMARY.importedAgain(url.hostname),
    });
    return {
      ok: true,
      siteId,
      version: saved.version,
      notes: [
        ...mapped.warnings,
        ...carried.lost.map((l) => notKeptWarning(l.section.type, l.fromPage)),
        NOTES.picturesKept,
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
        now: deps.now ?? new Date(),
      });
    } catch (error) {
      console.error(
        "[site-import] usage_not_logged:",
        error instanceof Error ? error.name : typeof error,
      );
    }
  }
}
