import {
  applySectionContent,
  generateSectionContent,
  generateSpecFromAnswers,
  slotOf,
  type ClaudeClient,
  type TokenUsage,
} from "@/ai";
import {
  DEFAULT_TEMPLATE,
  findTemplate,
  readQuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import { createSiteFromAnswers } from "../questionnaire-repository";
import { getSite, saveSite } from "../site-repository";
import { SiteRepositoryError } from "../sites";
import type { GenerationActor } from "./actor";
import {
  GenerationFailure,
  outcomeFor,
  siteView,
  type RunContext,
} from "./outcome";
import { SUMMARY } from "./strings";
import {
  generationRequestSchema,
  type GenerationOutcome,
  type GenerationRequest,
} from "./types";

/**
 * The server step of the generation flow (P3.6): one request in, one outcome
 * out, never a thrown error. Nothing here knows about a browser, a cookie or a
 * route; the caller (`actions.ts`) supplies who is asking (`actor`, the seam for
 * auth) and the AI client, so tests can supply a mock and a test database.
 *
 * Order of the checks, cheapest first and all before any billed call:
 * 1. the request is valid (it is user input);
 * 2. there is an actor, and the AI is set up;
 * 3. the site exists, is at the version the person saw (`conflict`) and has
 *    answers to write from;
 * 4. only then the AI is called, and the result is saved with the same
 *    `baseVersion` (a race after the call is still a `conflict`: nothing is
 *    overwritten, and the tokens spent are reported).
 *
 * What is saved, and what never is:
 * - `create`: the answers are saved first as version 1 (`createSiteFromAnswers`),
 *   so they survive a failed AI call, and the retry is "write again" on that
 *   site, never a second one. The text is version 2.
 * - `all`: new pages and navigation from the stored answers and the site's
 *   template (`findTemplate(design.template) ?? DEFAULT_TEMPLATE`, so a
 *   `custom` site is written with the default template's variants) and a new
 *   SEO description. Tokens, `design.template`, source, media library, forms,
 *   redirects, blog and the rest of `meta` stay as stored. Text and sections
 *   made by hand are replaced: the version before is in the history.
 * - `section`: only the text the AI writes inside that one section
 *   (`applySectionContent`); id, variant, media, visibility and every other
 *   part of the site stay exactly as they were.
 * - A failure writes nothing, except that a failed `create` keeps version 1.
 */

export interface GenerationDeps {
  /** From `resolveGenerationActor()`; `null` means nobody may write. */
  actor: GenerationActor | null;
  /** From `claudeClientFromEnv()`; `null` means no key. */
  ai: { client: ClaudeClient; model?: string } | null;
  /** For tests: the time stamped on a created site, and the retry waits. */
  now?: Date;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

type Ai = NonNullable<GenerationDeps["ai"]>;

export async function runGeneration(
  deps: GenerationDeps,
  input: unknown,
): Promise<GenerationOutcome> {
  const parsed = generationRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_request" };
  const { actor, ai } = deps;
  if (!actor) return { ok: false, code: "not_signed_in" };
  if (!ai) return { ok: false, code: "ai_not_set_up" };

  const context: RunContext = {};
  try {
    return await run(deps, actor, ai, parsed.data, context);
  } catch (error) {
    // A race lost at save time: the site we read is already stale, so look
    // again and show the newer version. (A conflict found before the AI call
    // already holds the newer version in `context.site`.)
    if (
      error instanceof SiteRepositoryError &&
      error.code === "conflict" &&
      parsed.data.kind !== "create" &&
      context.site?.version === parsed.data.baseVersion
    ) {
      try {
        const { current } = await getSite(actor.db, {
          organisationId: actor.organisationId,
          siteId: parsed.data.siteId,
        });
        context.site = siteView(
          parsed.data.siteId,
          current.version,
          current.spec,
        );
      } catch {
        // The conflict is still reported, without the newer version.
      }
    }
    return outcomeFor(error, context);
  }
}

async function run(
  deps: GenerationDeps,
  actor: GenerationActor,
  ai: Ai,
  request: GenerationRequest,
  context: RunContext,
): Promise<GenerationOutcome> {
  const { db, organisationId, authorId } = actor;

  if (request.kind === "create") {
    const site = await createSiteFromAnswers(db, {
      organisationId,
      projectId: actor.projectId,
      authorId,
      answers: request.answers,
      ...(deps.now ? { now: deps.now } : {}),
    });
    // The answers are safe from here on: a failure below keeps version 1.
    context.site = siteView(site.id, site.current.version, site.current.spec);
    return writeWholeSite(deps, actor, ai, context, {
      siteId: site.id,
      baseVersion: site.current.version,
      spec: site.current.spec,
      did: "create",
      summary: SUMMARY.created,
    });
  }

  const { current } = await getSite(db, {
    organisationId,
    siteId: request.siteId,
  });
  context.site = siteView(request.siteId, current.version, current.spec);
  if (current.version !== request.baseVersion) {
    // Before any billed call: the person looks at the newer version first.
    throw new SiteRepositoryError("conflict", "The site has a newer version", {
      baseVersion: request.baseVersion,
      currentVersion: current.version,
    });
  }

  if (request.kind === "all") {
    return writeWholeSite(deps, actor, ai, context, {
      siteId: request.siteId,
      baseVersion: current.version,
      spec: current.spec,
      did: "all",
      summary: SUMMARY.all,
    });
  }
  return writeSection(deps, actor, ai, context, {
    siteId: request.siteId,
    baseVersion: current.version,
    spec: current.spec,
    sectionId: request.sectionId,
  });
}

function aiOptions(deps: GenerationDeps, ai: Ai) {
  return {
    client: ai.client,
    ...(ai.model ? { model: ai.model } : {}),
    ...(deps.retryDelayMs === undefined
      ? {}
      : { retryDelayMs: deps.retryDelayMs }),
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  };
}

/** The whole site from the stored answers, saved as the next version. */
async function writeWholeSite(
  deps: GenerationDeps,
  actor: GenerationActor,
  ai: Ai,
  context: RunContext,
  target: {
    siteId: string;
    baseVersion: number;
    spec: SiteSpec;
    did: "create" | "all";
    summary: string;
  },
): Promise<GenerationOutcome> {
  const stored = target.spec;
  const answers = readQuestionnaireAnswers(stored.source);
  if (!answers) throw new GenerationFailure("no_answers");

  const fresh = await generateSpecFromAnswers({
    ...aiOptions(deps, ai),
    answers,
    template: findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE,
    siteId: target.siteId,
    updatedBy: actor.authorId,
    ...(deps.now ? { now: deps.now } : {}),
  });
  context.usage = fresh.usage;

  // Text, pages and links are new. The design, the source and everything the
  // answers cannot make (media, forms, redirects, blog) stay as stored.
  const spec: SiteSpec = {
    ...stored,
    meta: {
      ...stored.meta,
      seo: { ...stored.meta.seo, description: fresh.spec.meta.seo.description },
    },
    pages: fresh.spec.pages,
    navigation: fresh.spec.navigation,
  };
  const saved = await saveSite(actor.db, {
    organisationId: actor.organisationId,
    siteId: target.siteId,
    baseVersion: target.baseVersion,
    authorId: actor.authorId,
    spec,
    changeSummary: target.summary,
  });
  return {
    ok: true,
    did: target.did,
    site: siteView(target.siteId, saved.version, saved.spec),
    warnings: fresh.warnings,
    usage: fresh.usage,
  };
}

/** The text of one section, merged into what is stored and saved as the next version. */
async function writeSection(
  deps: GenerationDeps,
  actor: GenerationActor,
  ai: Ai,
  context: RunContext,
  target: {
    siteId: string;
    baseVersion: number;
    spec: SiteSpec;
    sectionId: string;
  },
): Promise<GenerationOutcome> {
  const stored = target.spec;
  const section: Section | undefined = stored.pages
    .flatMap((page) => page.sections)
    .find((candidate) => candidate.id === target.sectionId);
  const slot = section ? slotOf(section) : undefined;
  if (!section || !slot) throw new GenerationFailure("section_not_found");
  const answers = readQuestionnaireAnswers(stored.source);
  if (!answers) throw new GenerationFailure("no_answers");

  const generated = await generateSectionContent({
    ...aiOptions(deps, ai),
    answers,
    template: findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE,
    slot,
    heroButton: section.type === "hero" && !!section.content.primaryButton,
  });
  const usage: TokenUsage = generated.usage;
  context.usage = usage;

  const rewritten = applySectionContent(section, generated.content);
  const spec: SiteSpec = {
    ...stored,
    pages: stored.pages.map((page) => ({
      ...page,
      sections: page.sections.map((candidate) =>
        candidate.id === rewritten.id ? rewritten : candidate,
      ),
    })),
  };
  const saved = await saveSite(actor.db, {
    organisationId: actor.organisationId,
    siteId: target.siteId,
    baseVersion: target.baseVersion,
    authorId: actor.authorId,
    spec,
    changeSummary: SUMMARY.section(section.type),
  });
  return {
    ok: true,
    did: "section",
    site: siteView(target.siteId, saved.version, saved.spec),
    warnings: [],
    usage,
  };
}
