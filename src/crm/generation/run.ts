import {
  updateFooterLinks,
  updatePhotos,
  updateReviews,
  updateSectionFromAnswers,
  AiGenerationError,
  applySectionContent,
  carryOverTeamWork,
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
  type QuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import type { AiRequestKind, LimitReason } from "../ai-limits";
import { finishAiCall, NO_USAGE, reserveAiCall } from "../ai-usage-repository";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { createSiteFromAnswers } from "../questionnaire-repository";
import { mayStartWriting } from "./permission";
import { getSite, saveSite } from "../site-repository";
import { SiteRepositoryError } from "../sites";
import type { GenerationActor } from "./actor";
import {
  GenerationFailure,
  outcomeFor,
  siteView,
  type RunContext,
} from "./outcome";
import {
  keptDetailWarning,
  keptLinkWarning,
  keptPhotosWarning,
  keptReviewsWarning,
  notKeptWarning,
  SUMMARY,
  UI,
} from "./strings";
import {
  generationRequestSchema,
  type FailureCode,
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
 *    answers to write from (and, for one section, the section exists);
 * 4. the organisation's AI limits are checked and a usage row is reserved
 *    (`metered`, P3.7), so two tabs cannot both pass;
 * 5. only then the AI is called, and the result is saved with the same
 *    `baseVersion` (a race after the call is still a `conflict`: nothing is
 *    overwritten, and the tokens spent are reported);
 * 6. whatever happened in step 5, the tokens the AI used (a failed call is
 *    billed too) are written to the usage log, and the outcome carries them.
 *
 * What is saved, and what never is:
 * - `create`: the answers are saved first as version 1 (`createSiteFromAnswers`),
 *   so they survive a failed AI call, and the retry is "write again" on that
 *   site, never a second one. The text is version 2.
 * - `all`: new pages and navigation from the stored answers and the site's
 *   template (`findTemplate(design.template) ?? DEFAULT_TEMPLATE`, so a
 *   `custom` site is written with the default template's variants) and a new
 *   SEO description. Tokens, `design.template`, source, media library, forms,
 *   redirects, blog and the rest of `meta` stay as stored. The team's work on
 *   the pages is carried over (P4.12): pictures, hidden sections and sections
 *   added by hand; what cannot be kept is reported in the warnings.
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
  /**
   * For tests: the time stamped on a created site and on the usage log (and so
   * the day, month and hour the limits count in), and the retry waits.
   */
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

  const context: RunContext = {};
  // Saving the answers needs no AI, so a missing key does not stop it (P3.15).
  if (parsed.data.kind === "save") {
    try {
      return await runSave(deps, actor, parsed.data.answers, context);
    } catch (error) {
      return outcomeFor(error, context);
    }
  }
  // Putting the footer links in needs no AI, so a missing key does not stop it.
  if (
    !ai &&
    parsed.data.kind !== "footer" &&
    parsed.data.kind !== "reviews" &&
    parsed.data.kind !== "photos"
  ) {
    return { ok: false, code: "ai_not_set_up" };
  }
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

/**
 * `save`: the answers as a site, version 1, and nothing else. Who may write
 * comes first (as for `create`); there is no limit to read and no usage to log,
 * because nothing is billed. The answers are checked again by the repository.
 */
async function runSave(
  deps: GenerationDeps,
  actor: GenerationActor,
  answers: QuestionnaireAnswers,
  context: RunContext,
): Promise<GenerationOutcome> {
  const { db, organisationId, authorId } = actor;
  if (
    !(await mayStartWriting(db, {
      organisationId,
      companyId: actor.companyId,
      userId: authorId,
    }))
  ) {
    return { ok: false, code: "not_allowed" };
  }
  const site = await createSiteFromAnswers(db, {
    organisationId,
    companyId: actor.companyId,
    authorId,
    answers,
    ...(deps.now ? { now: deps.now } : {}),
  });
  context.site = siteView(site.id, site.current.version, site.current.spec);
  return {
    ok: true,
    did: "save",
    site: context.site,
    warnings: [],
    usage: NO_USAGE,
  };
}

async function run(
  deps: GenerationDeps,
  actor: GenerationActor,
  ai: Ai | null,
  request: Exclude<GenerationRequest, { kind: "save" }>,
  context: RunContext,
): Promise<GenerationOutcome> {
  const { db, organisationId, authorId } = actor;

  if (request.kind === "create") {
    if (!ai) return { ok: false, code: "ai_not_set_up" };
    // Who may write comes first: before a limit is read, before the answers are saved.
    if (
      !(await mayStartWriting(db, {
        organisationId,
        companyId: actor.companyId,
        userId: authorId,
      }))
    ) {
      return { ok: false, code: "not_allowed" };
    }
    // The limit is checked before the answers are saved, so a person over a
    // limit saves nothing and keeps the answers on the page.
    return metered(
      deps,
      actor,
      context,
      { kind: "create", companyId: actor.companyId },
      async () => {
        const site = await createSiteFromAnswers(db, {
          organisationId,
          companyId: actor.companyId,
          authorId,
          answers: request.answers,
          ...(deps.now ? { now: deps.now } : {}),
        });
        // The answers are safe from here on: a failure below keeps version 1.
        context.site = siteView(
          site.id,
          site.current.version,
          site.current.spec,
        );
        return writeWholeSite(deps, actor, ai, context, {
          siteId: site.id,
          baseVersion: site.current.version,
          spec: site.current.spec,
          answers: answersOf(site.current.spec),
          did: "create",
          summary: SUMMARY.created,
        });
      },
    );
  }

  const { companyId, current } = await getSite(db, {
    organisationId,
    siteId: request.siteId,
  });
  if (
    !(await mayStartWriting(db, {
      organisationId,
      companyId,
      siteId: request.siteId,
      userId: authorId,
    }))
  ) {
    // Nothing of the site is shown to someone who may not write it (no `site` in the outcome).
    return { ok: false, code: "not_allowed" };
  }
  context.site = siteView(request.siteId, current.version, current.spec);
  if (current.version !== request.baseVersion) {
    // Before any billed call: the person looks at the newer version first.
    throw new SiteRepositoryError("conflict", "The site has a newer version", {
      baseVersion: request.baseVersion,
      currentVersion: current.version,
    });
  }

  if (request.kind === "footer") {
    return writeFooterLinks(actor, context, {
      siteId: request.siteId,
      baseVersion: current.version,
      spec: current.spec,
    });
  }
  if (request.kind === "reviews") {
    return writeReviews(actor, context, {
      siteId: request.siteId,
      baseVersion: current.version,
      spec: current.spec,
    });
  }
  if (request.kind === "photos") {
    return writePhotos(actor, context, {
      siteId: request.siteId,
      baseVersion: current.version,
      spec: current.spec,
    });
  }
  if (!ai) return { ok: false, code: "ai_not_set_up" };
  const spend = { companyId, siteId: request.siteId };
  if (request.kind === "write") {
    // The first text of a site that has only its answers: like writing the
    // whole site again, but it is the first time (so it reads as "written").
    const answers = answersOf(current.spec);
    return metered(deps, actor, context, { ...spend, kind: "create" }, () =>
      writeWholeSite(deps, actor, ai, context, {
        siteId: request.siteId,
        baseVersion: current.version,
        spec: current.spec,
        answers,
        did: "create",
        summary: SUMMARY.created,
      }),
    );
  }
  if (request.kind === "all") {
    const answers = answersOf(current.spec);
    return metered(deps, actor, context, { ...spend, kind: "all" }, () =>
      writeWholeSite(deps, actor, ai, context, {
        siteId: request.siteId,
        baseVersion: current.version,
        spec: current.spec,
        answers,
        did: "all",
        summary: SUMMARY.all,
      }),
    );
  }
  const section = findWritableSection(current.spec, request.sectionId);
  const answers = answersOf(current.spec);
  return metered(deps, actor, context, { ...spend, kind: "section" }, () =>
    writeSection(deps, actor, ai, context, {
      siteId: request.siteId,
      baseVersion: current.version,
      spec: current.spec,
      answers,
      section,
    }),
  );
}

/** The answers a stored site is written from, or the failure that says it has none. */
function answersOf(spec: SiteSpec): QuestionnaireAnswers {
  const answers = readQuestionnaireAnswers(spec.source);
  if (!answers) throw new GenerationFailure("no_answers");
  return answers;
}

/** A section the AI writes, or the failure that says there is none like it. */
function findWritableSection(spec: SiteSpec, sectionId: string): Section {
  const section = spec.pages
    .flatMap((page) => page.sections)
    .find((candidate) => candidate.id === sectionId);
  if (!section || !slotOf(section)) {
    throw new GenerationFailure("section_not_found");
  }
  return section;
}

const LIMIT_CODE: Record<LimitReason, FailureCode> = {
  month: "limit_month",
  day: "limit_day",
  site_hour: "limit_site",
  busy: "busy",
};

/**
 * Everything that spends the organisation's AI allowance happens inside
 * `work`, and only after the limits said yes (P3.7):
 *
 * - the organisation's own limits are read, and a usage row is reserved before
 *   anything is billed. A limit that is reached ends the request here with its
 *   own failure code, and nothing was created, called or saved;
 * - when `work` ends, however it ends, the tokens it used go to the log: from
 *   the AI error on a failed call (they are billed even when the answer is
 *   unusable), or from the call that did answer when the save then fails or
 *   loses a race. A request that never reached the AI is logged as cancelled
 *   and is not counted.
 * - a failure to write the log is reported to the server log (the name only)
 *   and never changes what the person sees: the row keeps counting its
 *   estimate, which is the safe side.
 */
async function metered(
  deps: GenerationDeps,
  actor: GenerationActor,
  context: RunContext,
  spend: { kind: AiRequestKind; companyId: string; siteId?: string },
  work: () => Promise<GenerationOutcome>,
): Promise<GenerationOutcome> {
  const { limits } = await getOrganisationSettings(
    actor.db,
    actor.organisationId,
  );
  const reservation = await reserveAiCall(actor.db, {
    organisationId: actor.organisationId,
    companyId: spend.companyId,
    ...(spend.siteId ? { siteId: spend.siteId } : {}),
    authorId: actor.authorId,
    kind: spend.kind,
    limits,
    now: deps.now ?? new Date(),
  });
  if (!reservation.ok)
    throw new GenerationFailure(LIMIT_CODE[reservation.reason]);

  const settle = async (usage: TokenUsage) => {
    // A first write learns its site while it runs.
    const siteId = spend.siteId ? undefined : context.site?.siteId;
    try {
      await finishAiCall(actor.db, {
        id: reservation.id,
        usage,
        ...(siteId ? { siteId } : {}),
        now: deps.now ?? new Date(),
      });
    } catch (error) {
      console.error(
        "[generation] usage_not_logged:",
        error instanceof Error ? error.name : typeof error,
      );
    }
  };

  try {
    const outcome = await work();
    await settle(outcome.ok ? outcome.usage : (context.usage ?? NO_USAGE));
    return outcome;
  } catch (error) {
    await settle(
      error instanceof AiGenerationError
        ? error.usage
        : (context.usage ?? NO_USAGE),
    );
    throw error;
  }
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
    answers: QuestionnaireAnswers;
    did: "create" | "all";
    summary: string;
  },
): Promise<GenerationOutcome> {
  const stored = target.spec;

  const fresh = await generateSpecFromAnswers({
    ...aiOptions(deps, ai),
    answers: target.answers,
    template: findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE,
    siteId: target.siteId,
    updatedBy: actor.authorId,
    ...(deps.now ? { now: deps.now } : {}),
  });
  context.usage = fresh.usage;

  // Text, pages and links are new. The design, the source and everything the
  // answers cannot make (media, forms, redirects, blog) stay as stored, and so
  // does the team's work on the pages: pictures, hidden sections and sections
  // added by hand (`carryOverTeamWork`, P4.12).
  const carried = carryOverTeamWork(stored, fresh.spec);
  const spec: SiteSpec = carried.spec;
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
    warnings: [
      ...fresh.warnings,
      ...carried.lost.map((l) => notKeptWarning(l.section.type, l.fromPage)),
    ],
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
    answers: QuestionnaireAnswers;
    section: Section;
  },
): Promise<GenerationOutcome> {
  const stored = target.spec;
  const { section } = target;
  const slot = slotOf(section);
  if (!slot) throw new GenerationFailure("section_not_found");

  const generated = await generateSectionContent({
    ...aiOptions(deps, ai),
    answers: target.answers,
    template: findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE,
    slot,
    heroButton: section.type === "hero" && !!section.content.primaryButton,
  });
  const usage: TokenUsage = generated.usage;
  context.usage = usage;

  // The text is the AI's. What the answers decide (the contact details, where
  // the main button leads) is put in by code, so a changed answer reaches this
  // section without a whole-site rewrite; what the team changed is kept.
  const written = applySectionContent(section, generated.content);
  const {
    section: rewritten,
    source,
    kept,
  } = updateSectionFromAnswers(stored, written, target.answers);
  const spec: SiteSpec = {
    ...stored,
    source,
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
    warnings: kept.map((detail) => keptDetailWarning(detail, section.type)),
    usage,
  };
}

/**
 * `footer`: the social links of the answers in the footer menu (no AI, nothing
 * billed). When the menu already matches, nothing is saved.
 */
async function writeFooterLinks(
  actor: GenerationActor,
  context: RunContext,
  target: { siteId: string; baseVersion: number; spec: SiteSpec },
): Promise<GenerationOutcome> {
  const update = updateFooterLinks(target.spec, answersOf(target.spec));
  const warnings = update.kept.map(keptLinkWarning);
  if (!update.changed) {
    return {
      ok: true,
      did: "footer",
      site: siteView(target.siteId, target.baseVersion, target.spec),
      warnings: [UI.footerUpToDate, ...warnings],
      usage: NO_USAGE,
    };
  }
  const saved = await saveSite(actor.db, {
    organisationId: actor.organisationId,
    siteId: target.siteId,
    baseVersion: target.baseVersion,
    authorId: actor.authorId,
    spec: update.spec,
    changeSummary: SUMMARY.footer,
  });
  context.site = siteView(target.siteId, saved.version, saved.spec);
  return {
    ok: true,
    did: "footer",
    site: context.site,
    warnings,
    usage: NO_USAGE,
  };
}

/**
 * `reviews`: the customer reviews of the answers in the reviews section (no AI,
 * nothing billed). When the section already matches, nothing is saved.
 */
async function writeReviews(
  actor: GenerationActor,
  context: RunContext,
  target: { siteId: string; baseVersion: number; spec: SiteSpec },
): Promise<GenerationOutcome> {
  const update = updateReviews(target.spec, answersOf(target.spec));
  const warnings = update.kept.map(keptReviewsWarning);
  if (!update.changed) {
    return {
      ok: true,
      did: "reviews",
      site: siteView(target.siteId, target.baseVersion, target.spec),
      warnings: [UI.reviewsUpToDate, ...warnings],
      usage: NO_USAGE,
    };
  }
  const saved = await saveSite(actor.db, {
    organisationId: actor.organisationId,
    siteId: target.siteId,
    baseVersion: target.baseVersion,
    authorId: actor.authorId,
    spec: update.spec,
    changeSummary: SUMMARY.reviews,
  });
  context.site = siteView(target.siteId, saved.version, saved.spec);
  return {
    ok: true,
    did: "reviews",
    site: context.site,
    warnings,
    usage: NO_USAGE,
  };
}

/**
 * `photos`: the photos of the answers in the home page gallery (no AI, nothing
 * billed, no stored file touched: only references change). When the gallery
 * already matches, nothing is saved.
 */
async function writePhotos(
  actor: GenerationActor,
  context: RunContext,
  target: { siteId: string; baseVersion: number; spec: SiteSpec },
): Promise<GenerationOutcome> {
  const update = updatePhotos(target.spec, answersOf(target.spec));
  const warnings = update.kept.map(keptPhotosWarning);
  if (!update.changed) {
    return {
      ok: true,
      did: "photos",
      site: siteView(target.siteId, target.baseVersion, target.spec),
      warnings: [UI.photosUpToDate, ...warnings],
      usage: NO_USAGE,
    };
  }
  const saved = await saveSite(actor.db, {
    organisationId: actor.organisationId,
    siteId: target.siteId,
    baseVersion: target.baseVersion,
    authorId: actor.authorId,
    spec: update.spec,
    changeSummary: SUMMARY.photos,
  });
  context.site = siteView(target.siteId, saved.version, saved.spec);
  return {
    ok: true,
    did: "photos",
    site: context.site,
    warnings,
    usage: NO_USAGE,
  };
}
