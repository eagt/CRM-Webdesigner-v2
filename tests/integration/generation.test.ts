import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { ClaudeApiError } from "@/ai";
import { runGeneration, type GenerationDeps } from "@/crm/generation/run";
import { retryRequest } from "@/crm/generation/state";
import type {
  GenerationOutcome,
  GenerationRequest,
} from "@/crm/generation/types";
import { createSiteFromAnswers } from "@/crm/questionnaire-repository";
import {
  getSite,
  getVersion,
  listVersions,
  saveSite,
} from "@/crm/site-repository";
import { diffSpecs, siteSpecSchema, type SiteSpec } from "@/spec";
import { bakery, edited, minimal, noSleep } from "../ai/helpers";
import {
  createMockClaude,
  loadClaudeFixture,
  type ClaudeFixture,
  type ClaudeStep,
  type MockClaude,
} from "../mocks/claude";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P3.6 against the real local database, with a mock Claude (no AI call is ever
// made): the whole path of the generation flow, what it saves and what it
// leaves alone. Writes are committed and removed by `SiteFixtures`.

const fixtures = new SiteFixtures();
const db = serviceDb();
let company: string;
let author: string;
let otherOrg: string;
let otherCompany: string;

beforeAll(async () => {
  company = await fixtures.company();
  author = await fixtures.author();
  // Only an administrator or an assigned team member may start writing (P5.10).
  await fixtures.member(AGENCY_ID, author, "admin");
  otherOrg = await fixtures.organisation();
  otherCompany = await fixtures.company(otherOrg);
});
afterAll(() => fixtures.cleanup());

const NOW = new Date("2026-11-27T10:00:00.000Z");
const whole = () => loadClaudeFixture("site-content-bakery");
const wholeMinimal = () => loadClaudeFixture("site-content-minimal");
const invalid = () => loadClaudeFixture("site-content-bakery-invalid");

function deps(claude: MockClaude | null, over: Partial<GenerationDeps> = {}) {
  return {
    actor: {
      db,
      organisationId: AGENCY_ID,
      companyId: company,
      authorId: author,
    },
    ai: claude ? { client: claude } : null,
    now: NOW,
    sleep: noSleep,
    ...over,
  } satisfies GenerationDeps;
}

async function ok(
  outcome: Promise<GenerationOutcome>,
): Promise<Extract<GenerationOutcome, { ok: true }>> {
  const result = await outcome;
  if (!result.ok) throw new Error(`Expected success, got ${result.code}`);
  return result;
}

async function failed(
  outcome: Promise<GenerationOutcome>,
): Promise<Extract<GenerationOutcome, { ok: false }>> {
  const result = await outcome;
  if (result.ok) throw new Error("Expected a failure, got success");
  return result;
}

const history = async (siteId: string, organisationId = AGENCY_ID) =>
  (await listVersions(db, { organisationId, siteId })).map(
    (v) => [v.version, v.changeSummary] as const,
  );

const siteCount = async () => {
  const { count } = await db
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq("company_id", company);
  return count;
};

/** A site written by the flow, ready for rewrites. */
async function writtenSite(answers = bakery()) {
  const claude = createMockClaude([whole()]);
  const result = await ok(
    runGeneration(deps(claude), { kind: "create", answers }),
  );
  return result.site;
}

const current = async (siteId: string, organisationId = AGENCY_ID) =>
  (await getSite(db, { organisationId, siteId })).current;

describe("create: the answers are saved first, then the site is written", () => {
  it("saves version 1 (the answers) and version 2 (the text), and returns the site to rewrite", async () => {
    const claude = createMockClaude([whole()]);
    const outcome = await ok(
      runGeneration(deps(claude), { kind: "create", answers: bakery() }),
    );
    expect(outcome.did).toBe("create");
    expect(outcome.site.version).toBe(2);
    expect(outcome.warnings).toEqual([]);
    expect(outcome.usage).toEqual({
      inputTokens: 812,
      outputTokens: 436,
      calls: 1,
    });
    expect(claude.calls).toHaveLength(1);

    const { siteId } = outcome.site;
    expect(await history(siteId)).toEqual([
      [2, "Wrote the site with AI"],
      [1, "Created from the questionnaire"],
    ]);

    const v1 = (
      await getVersion(db, { organisationId: AGENCY_ID, siteId, version: 1 })
    ).spec;
    const v2 = (await current(siteId)).spec;
    // Version 1 is the starter: the answers, and no text yet.
    expect(v1.pages.every((p) => p.sections.length === 0)).toBe(true);
    // The same answers; the written site also records what code put in it.
    expect(v2.source).toEqual({
      ...v1.source,
      written: expect.objectContaining({ contact: expect.any(Object) }),
    });
    // Version 2 is the written site, valid, from the template, authored by the person.
    expect(siteSpecSchema.safeParse(v2).success).toBe(true);
    expect(v2.design.template).toBe("essential");
    expect(v2.meta).toMatchObject({
      version: 2,
      updatedBy: author,
      id: siteId,
    });
    expect(
      v2.pages.find((p) => p.slug === "")?.sections.map((s) => s.type),
    ).toEqual(["hero", "faq", "cta", "footer"]); // FAQ and CTA: P8.6a
    // The screen can list what to rewrite.
    expect(
      outcome.site.pages.flatMap((p) => p.sections.map((s) => s.type)),
    ).toEqual(["hero", "faq", "cta", "about", "services", "contact"]);
  });

  // Answers with no contact are only ever old ones (P3.23): refused as a new
  // site, still written from when they are stored.
  it("answers with no email or phone: refused as a new site, and written from a stored one with what the plan warned about", async () => {
    const answers = edited(minimal(), (a) => {
      a.pages.wanted = ["home", "contact"];
    });
    const claude = createMockClaude([wholeMinimal()]);
    const before = await siteCount();
    for (const kind of ["create", "save"] as const) {
      expect(await runGeneration(deps(claude), { kind, answers })).toEqual({
        ok: false,
        code: "invalid_request",
      });
    }
    expect(await siteCount()).toBe(before);
    expect(claude.calls).toHaveLength(0);

    const stored = await createSiteFromAnswers(db, {
      organisationId: AGENCY_ID,
      companyId: company,
      authorId: author,
      answers,
    });
    const outcome = await ok(
      runGeneration(deps(claude), {
        kind: "write",
        siteId: stored.id,
        baseVersion: 1,
      }),
    );
    expect(outcome.warnings).toEqual([
      "The contact page has no section: no email, phone or location was given.",
    ]);
  });

  const cases: [string, () => ClaudeStep[], number][] = [
    [
      "api_error",
      () => [
        new ClaudeApiError("api_error", "401", {
          status: 401,
          retryable: false,
        }),
      ],
      0,
    ],
    [
      "no_output",
      () => [
        { name: "t", response: { text: "I cannot do that." } } as ClaudeFixture,
      ],
      1,
    ],
    [
      "truncated",
      () => [
        {
          ...whole(),
          response: { ...whole().response, stop_reason: "max_tokens" },
        },
      ],
      1,
    ],
    ["invalid_output", () => [invalid(), invalid(), invalid()], 3],
  ];
  for (const [code, script, calls] of cases) {
    it(`${code}: keeps version 1 with the answers, reports the tokens, and the retry writes the same site`, async () => {
      const before = await siteCount();
      const claude = createMockClaude(script());
      const outcome = await failed(
        runGeneration(deps(claude), { kind: "create", answers: bakery() }),
      );
      expect(outcome.code).toBe(code);
      expect(claude.remaining()).toBe(0);
      expect(outcome.usage?.calls ?? 0).toBe(calls);
      // The answers are saved and nothing else is.
      const site = outcome.site;
      expect(site).toMatchObject({ version: 1, pages: expect.any(Array) });
      expect(site?.pages.every((p) => p.sections.length === 0)).toBe(true);
      expect(await history(site!.siteId)).toEqual([
        [1, "Created from the questionnaire"],
      ]);
      expect(await siteCount()).toBe((before ?? 0) + 1);

      // "Try Again": the whole site, on the same site, no second one.
      const retry = retryRequest({
        phase: "error",
        request: { kind: "create", answers: bakery() },
        code: outcome.code,
        site,
      });
      expect(retry).toEqual({
        kind: "all",
        siteId: site!.siteId,
        baseVersion: 1,
      });
      const second = await ok(
        runGeneration(deps(createMockClaude([whole()])), retry),
      );
      expect(second.site).toMatchObject({ siteId: site!.siteId, version: 2 });
      expect(await siteCount()).toBe((before ?? 0) + 1);
    });
  }

  it("without a key: says so, and saves nothing at all (not even the answers)", async () => {
    const before = await siteCount();
    expect(
      await runGeneration(deps(null), { kind: "create", answers: bakery() }),
    ).toEqual({ ok: false, code: "ai_not_set_up" });
    expect(await siteCount()).toBe(before);
  });

  it("a company that is not in the person's organisation writes nothing and costs nothing", async () => {
    const claude = createMockClaude([]);
    const outcome = await failed(
      runGeneration(
        deps(claude, {
          actor: {
            db,
            organisationId: AGENCY_ID,
            companyId: otherCompany,
            authorId: author,
          },
        }),
        { kind: "create", answers: bakery() },
      ),
    );
    // Checked before anything else, so a foreign company is simply refused.
    expect(outcome.code).toBe("not_allowed");
    expect(outcome.site).toBeUndefined();
    expect(claude.calls).toHaveLength(0);
  });
});

describe("regenerate the whole site", () => {
  it("adds a version and never loses the first one; hand-made design stays", async () => {
    const site = await writtenSite();
    const v2 = await current(site.siteId);
    // Someone changed the brand colour in the editor (version 3).
    const tweaked: SiteSpec = structuredClone(v2.spec);
    tweaked.design.tokens.colors.primary = "#1d4ed8";
    const v3 = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      baseVersion: 2,
      authorId: author,
      spec: tweaked,
      changeSummary: "Changed the colour",
    });

    const claude = createMockClaude([whole()]);
    const outcome = await ok(
      runGeneration(deps(claude), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: v3.version,
      }),
    );
    expect(outcome.did).toBe("all");
    expect(outcome.site.version).toBe(4);
    expect(await history(site.siteId)).toEqual([
      [4, "Wrote the whole site again with AI"],
      [3, "Changed the colour"],
      [2, "Wrote the site with AI"],
      [1, "Created from the questionnaire"],
    ]);

    // Every earlier version is still there, unchanged.
    const old = await getVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      version: 2,
    });
    expect(old.spec).toEqual(v2.spec);

    const next = (await current(site.siteId)).spec;
    expect(next.design.tokens.colors.primary).toBe("#1d4ed8");
    expect(next.design.template).toBe("essential");
    expect(next.source).toEqual(v2.spec.source);
    expect(next.meta.name).toBe(v2.spec.meta.name);
    expect(siteSpecSchema.safeParse(next).success).toBe(true);
    // The design and the source are not in the difference: only content is.
    const diff = diffSpecs(tweaked, next);
    expect(diff.design).toEqual([]);
    expect(diff.source).toEqual([]);
  });

  it("keeps the team's work (P4.12): pictures, a hidden section and a section added by hand survive the rewrite; the AI is called once, by the rewrite only", async () => {
    const site = await writtenSite();
    const v2 = await current(site.siteId);
    // The team's work in version 3: a picture and a hidden about section.
    const worked: SiteSpec = structuredClone(v2.spec);
    worked.mediaLibrary = [
      {
        id: "img_1",
        kind: "image",
        url: "/media/img_1.jpg",
        alt: "The shop front",
        width: 800,
        height: 600,
      },
    ];
    const home = worked.pages.find((p) => p.slug === "")!;
    const hero = home.sections.find((s) => s.type === "hero")!;
    hero.media = ["img_1"];
    if (hero.type === "hero") hero.content.visual = "img_1";
    const about = worked.pages
      .find((p) => p.slug === "about")!
      .sections.find((s) => s.type === "about")!;
    about.visible = false;
    home.sections.splice(1, 0, {
      id: "services-1",
      type: "services",
      variant: "grid",
      content: {
        heading: "Our own list",
        items: [{ title: "One", description: "Added by the team" }],
      },
      media: [],
      visible: true,
    } as never);
    const v3 = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      baseVersion: 2,
      authorId: author,
      spec: siteSpecSchema.parse(worked),
      changeSummary: "Team's work",
    });

    // The only AI there is is a mock; the rewrite makes one call, no other.
    const claude = createMockClaude([whole()]);
    const outcome = await ok(
      runGeneration(deps(claude), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: v3.version,
      }),
    );
    expect(claude.calls).toHaveLength(1);

    const next = (await current(site.siteId)).spec;
    expect(siteSpecSchema.safeParse(next).success).toBe(true);
    expect(next.mediaLibrary.map((m) => m.id)).toEqual(["img_1"]);
    const nextHome = next.pages.find((p) => p.slug === "")!;
    const nextHero = nextHome.sections.find((s) => s.type === "hero")!;
    expect(nextHero.media).toEqual(["img_1"]);
    expect(nextHero.type === "hero" && nextHero.content.visual).toBe("img_1");
    // New text on the hero, the team's section still right after it.
    expect(nextHome.sections.map((s) => s.id)).toEqual([
      "sec_home_hero",
      "services-1",
      "sec_home_faq",
      "sec_home_cta",
      "sec_home_footer",
    ]);
    const nextAbout = next.pages
      .find((p) => p.slug === "about")!
      .sections.find((s) => s.type === "about")!;
    expect(nextAbout.visible).toBe(false);
    // Nothing the team made is reported as lost, and the screen's list is there.
    expect(outcome.warnings).toEqual([]);
    expect(outcome.site.rewrite?.hidden).toEqual([
      { page: "About", section: "about" },
    ]);
    expect(outcome.site.rewrite?.addedByHand).toEqual([
      { page: "Home", section: "services" },
    ]);
  });

  it("is refused before the AI is called when the person is looking at an old version", async () => {
    const site = await writtenSite();
    const claude = createMockClaude([]);
    const outcome = await failed(
      runGeneration(deps(claude), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 1,
      }),
    );
    expect(outcome.code).toBe("conflict");
    expect(outcome.site?.version).toBe(2);
    expect(claude.calls).toHaveLength(0);
    expect((await history(site.siteId)).length).toBe(2);
  });

  it("loses the race gracefully: someone saves while the AI is writing, nothing is overwritten, the newer version is shown, the tokens are reported", async () => {
    const site = await writtenSite();
    const inner = createMockClaude([whole()]);
    const racing: MockClaude = {
      ...inner,
      messages: {
        async create(params) {
          // Another person saves version 3 while this call is in flight.
          const latest = await current(site.siteId);
          await saveSite(db, {
            organisationId: AGENCY_ID,
            siteId: site.siteId,
            baseVersion: latest.version,
            authorId: author,
            spec: latest.spec,
            changeSummary: "Someone else's save",
          });
          return inner.messages.create(params);
        },
      },
    };
    const outcome = await failed(
      runGeneration(deps(racing), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 2,
      }),
    );
    expect(outcome.code).toBe("conflict");
    expect(outcome.site?.version).toBe(3);
    expect(outcome.usage?.calls).toBe(1);
    expect(await history(site.siteId)).toEqual([
      [3, "Someone else's save"],
      [2, "Wrote the site with AI"],
      [1, "Created from the questionnaire"],
    ]);
  });

  it("an AI failure leaves the site exactly as it was, and says which failure", async () => {
    const site = await writtenSite();
    const before = await current(site.siteId);
    const claude = createMockClaude([
      new ClaudeApiError("api_error", "500", { status: 500, retryable: false }),
    ]);
    const outcome = await failed(
      runGeneration(deps(claude), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 2,
      }),
    );
    expect(outcome.code).toBe("api_error");
    expect(outcome.site?.version).toBe(2);
    expect(await current(site.siteId)).toEqual(before);
  });

  it("says there are no answers for a site that has none, without calling the AI", async () => {
    const siteId = await fixtures.rawSite({
      companyId: company,
      authorId: author,
      versions: [
        {
          version: 1,
          spec: {
            ...validSpec(),
            source: {
              origin: "questionnaire",
              questionnaireAnswers: { businessName: "Old", tone: "plain" },
            },
          },
        },
      ],
    });
    const claude = createMockClaude([]);
    const outcome = await failed(
      runGeneration(deps(claude), { kind: "all", siteId, baseVersion: 1 }),
    );
    expect(outcome.code).toBe("no_answers");
    expect(claude.calls).toHaveLength(0);
  });

  it("does not find a site that does not exist or belongs to another organisation", async () => {
    const claude = createMockClaude([]);
    const elsewhere = await fixtures.rawSite({
      organisationId: otherOrg,
      companyId: otherCompany,
      authorId: author,
      versions: [{ version: 1, spec: validSpec() }],
    });
    for (const siteId of [randomUUID(), elsewhere]) {
      const outcome = await failed(
        runGeneration(deps(claude), { kind: "all", siteId, baseVersion: 1 }),
      );
      expect(outcome.code).toBe("not_found");
      expect(outcome.site).toBeUndefined();
    }
    expect(claude.calls).toHaveLength(0);
  });

  it("says a version it cannot read cannot be opened", async () => {
    const siteId = await fixtures.rawSite({
      companyId: company,
      authorId: author,
      versions: [{ version: 1, spec: { ...validSpec(), schemaVersion: 9999 } }],
    });
    const outcome = await failed(
      runGeneration(deps(createMockClaude([])), {
        kind: "all",
        siteId,
        baseVersion: 1,
      }),
    );
    expect(outcome.code).toBe("unreadable");
  });
});

describe("regenerate one section", () => {
  /** The written site, then an edit by hand: a picture, another variant, hidden. */
  async function editedSite() {
    const site = await writtenSite();
    const v2 = await current(site.siteId);
    const spec: SiteSpec = structuredClone(v2.spec);
    spec.mediaLibrary.push({
      id: "media_a",
      kind: "image",
      url: "/media/oven.jpg",
      alt: "The bakery oven",
      width: 1200,
      height: 800,
    });
    const about = spec.pages
      .flatMap((p) => p.sections)
      .find((s) => s.id === "sec_about_about");
    if (about?.type !== "about") throw new Error("expected about");
    about.variant = "image-left";
    about.visible = false;
    about.media = ["media_a"];
    about.content.visual = "media_a";
    const saved = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      baseVersion: 2,
      authorId: author,
      spec,
      changeSummary: "Added a picture",
    });
    return { siteId: site.siteId, version: saved.version, spec: saved.spec };
  }

  it("replaces only that section's text and keeps its id, variant, media and visibility; everything else is untouched", async () => {
    const stored = await editedSite();
    const claude = createMockClaude([loadClaudeFixture("section-about")]);
    const outcome = await ok(
      runGeneration(deps(claude), {
        kind: "section",
        siteId: stored.siteId,
        baseVersion: stored.version,
        sectionId: "sec_about_about",
      }),
    );
    expect(outcome.did).toBe("section");
    expect(outcome.site.version).toBe(stored.version + 1);
    expect(outcome.warnings).toEqual([]);
    expect(outcome.usage).toEqual({
      inputTokens: 310,
      outputTokens: 64,
      calls: 1,
    });
    // One small call, for this section only.
    expect(claude.calls).toHaveLength(1);
    const asked = JSON.stringify(claude.calls[0]);
    expect(asked).toContain("write_site_content");
    expect(asked).not.toContain("seo.description");

    const next = (await current(stored.siteId)).spec;
    const about = next.pages
      .flatMap((p) => p.sections)
      .find((s) => s.id === "sec_about_about");
    expect(about).toMatchObject({
      id: "sec_about_about",
      type: "about",
      variant: "image-left",
      visible: false,
      media: ["media_a"],
      content: {
        heading: "Baked by one family",
        visual: "media_a",
      },
    });
    // The rest of the spec is the stored one, to the byte, but for the version stamp.
    const expected = structuredClone(stored.spec);
    const target = expected.pages
      .flatMap((p) => p.sections)
      .find((s) => s.id === "sec_about_about");
    if (target?.type !== "about") throw new Error("expected about");
    target.content.heading = "Baked by one family";
    target.content.body = (about?.type === "about" && about.content.body) || "";
    expect({
      ...next,
      meta: { ...next.meta, version: 0, updatedAt: "", updatedBy: "" },
    }).toEqual({
      ...expected,
      meta: { ...expected.meta, version: 0, updatedAt: "", updatedBy: "" },
    });
    expect(await history(stored.siteId)).toEqual([
      [stored.version + 1, "Wrote the about section again with AI"],
      [stored.version, "Added a picture"],
      [2, "Wrote the site with AI"],
      [1, "Created from the questionnaire"],
    ]);
  });

  it("can write each of the four kinds of section", async () => {
    const site = await writtenSite();
    let version = site.version;
    for (const [id, fixture] of [
      ["sec_home_hero", "section-hero"],
      ["sec_services_services", "section-services"],
      ["sec_contact_contact", "section-contact"],
    ] as const) {
      const outcome = await ok(
        runGeneration(deps(createMockClaude([loadClaudeFixture(fixture)])), {
          kind: "section",
          siteId: site.siteId,
          baseVersion: version,
          sectionId: id,
        }),
      );
      expect(outcome.site.version).toBe(version + 1);
      version = outcome.site.version;
    }
    const spec = (await current(site.siteId)).spec;
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const hero = spec.pages[0]?.sections[0];
    expect(hero?.type === "hero" && hero.content.heading).toBe(
      "Every loaf starts before sunrise",
    );
  });

  it("is refused for an unknown section, and for one the AI does not write, before any call", async () => {
    const site = await writtenSite();
    const claude = createMockClaude([]);
    for (const sectionId of ["sec_nope", "sec_home_footer"]) {
      const outcome = await failed(
        runGeneration(deps(claude), {
          kind: "section",
          siteId: site.siteId,
          baseVersion: site.version,
          sectionId,
        }),
      );
      expect(outcome.code).toBe("section_not_found");
      expect(outcome.site?.version).toBe(site.version);
    }
    expect(claude.calls).toHaveLength(0);
    expect((await history(site.siteId)).length).toBe(2);
  });

  it("a failed rewrite changes nothing, and a stale version is a conflict", async () => {
    const site = await writtenSite();
    const request = (baseVersion: number): GenerationRequest => ({
      kind: "section",
      siteId: site.siteId,
      baseVersion,
      sectionId: "sec_home_hero",
    });
    const bad = await failed(
      runGeneration(
        deps(createMockClaude([invalid(), invalid(), invalid()])),
        request(2),
      ),
    );
    expect(bad.code).toBe("invalid_output");
    expect(bad.usage?.calls).toBe(3);
    const stale = createMockClaude([]);
    const conflict = await failed(runGeneration(deps(stale), request(1)));
    expect(conflict.code).toBe("conflict");
    expect(stale.calls).toHaveLength(0);
    expect((await history(site.siteId)).length).toBe(2);
  });

  it("writes nothing and says AI is not set up when there is no key", async () => {
    const site = await writtenSite();
    expect(
      await runGeneration(deps(null), {
        kind: "section",
        siteId: site.siteId,
        baseVersion: site.version,
        sectionId: "sec_home_hero",
      }),
    ).toEqual({ ok: false, code: "ai_not_set_up" });
    expect((await history(site.siteId)).length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// P3.7: the usage log and the limits, through the whole flow.
// ---------------------------------------------------------------------------

/** An organisation of its own, so its limits and its counts are the test's alone. */
async function limitedOrg(limits: Record<string, number> = {}) {
  const org = await fixtures.organisation();
  await fixtures.limits(org, limits);
  const companyId = await fixtures.company(org);
  await fixtures.member(org, author, "admin");
  return {
    org,
    companyId,
    actor: { db, organisationId: org, companyId, authorId: author },
  };
}
type Org = Awaited<ReturnType<typeof limitedOrg>>;

const at = (iso: string) => new Date(iso);
const later = (date: Date, minutes: number) =>
  new Date(date.getTime() + minutes * 60_000);

const usageRows = async (organisationId: string) =>
  (
    await withPg((pg) =>
      pg.query(
        "select * from public.ai_usage where organisation_id = $1 order by started_at, id",
        [organisationId],
      ),
    )
  ).rows;

const sitesOf = async (companyId: string) => {
  const { count } = await db
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId);
  return count;
};

function asOrg(
  o: Org,
  claude: MockClaude | null,
  now: Date,
  over: Partial<GenerationDeps> = {},
) {
  return deps(claude, { actor: o.actor, now, ...over });
}

/** A first write for the organisation, at a given time. */
async function createFor(
  o: Org,
  now: Date,
  claude = createMockClaude([whole()]),
) {
  return runGeneration(asOrg(o, claude, now), {
    kind: "create",
    answers: bakery(),
  });
}

/**
 * The database, with every query of one kind on one table answered with an
 * error: how a save, or the log itself, fails after the AI has answered.
 */
function breaking(
  base: SupabaseClient<Database>,
  table: string,
  method: "insert" | "update",
): SupabaseClient<Database> {
  const error = { code: "XX000", message: "the database is down (test)" };
  const dead: object = new Proxy(
    {},
    {
      get(_, key) {
        if (key === "then") {
          return (resolve: (value: unknown) => void) =>
            resolve({ data: null, error });
        }
        return () => dead;
      },
    },
  );
  return new Proxy(base, {
    get(target, key, receiver) {
      if (key !== "from") return Reflect.get(target, key, receiver);
      return (name: string) => {
        const builder = target.from(name as "sites");
        if (name !== table) return builder;
        return new Proxy(builder, {
          get(b, k, r) {
            return k === method ? () => dead : Reflect.get(b, k, r);
          },
        });
      };
    },
  });
}

describe("the usage log (P3.7)", () => {
  const NOW1 = at("2032-01-10T10:00:00.000Z");

  it("logs a first write against its company and its site, with the tokens it used", async () => {
    const o = await limitedOrg();
    const outcome = await ok(createFor(o, NOW1));
    const rows = await usageRows(o.org);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organisation_id: o.org,
      company_id: o.companyId,
      site_id: outcome.site.siteId,
      author_id: author,
      kind: "create",
      input_tokens: 812,
      output_tokens: 436,
      calls: 1,
      reserved_tokens: 12_000,
    });
    expect(rows[0].started_at.toISOString()).toBe(NOW1.toISOString());
    expect(rows[0].finished_at).not.toBeNull();
  });

  it("logs a rewrite against the company the site belongs to, which is not in the request", async () => {
    const o = await limitedOrg();
    const site = (await ok(createFor(o, NOW1))).site;
    await ok(
      runGeneration(asOrg(o, createMockClaude([whole()]), later(NOW1, 5)), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    const section = await ok(
      runGeneration(
        asOrg(
          o,
          createMockClaude([loadClaudeFixture("section-about")]),
          later(NOW1, 10),
        ),
        {
          kind: "section",
          siteId: site.siteId,
          baseVersion: 3,
          sectionId: "sec_about_about",
        },
      ),
    );
    expect(section.usage).toEqual({
      inputTokens: 310,
      outputTokens: 64,
      calls: 1,
    });
    const rows = await usageRows(o.org);
    expect(
      rows.map((r) => [
        r.kind,
        r.input_tokens + r.output_tokens,
        r.reserved_tokens,
      ]),
    ).toEqual([
      ["create", 1248, 12_000],
      ["all", 1248, 12_000],
      ["section", 374, 4_000],
    ]);
    for (const row of rows) {
      expect(row.company_id).toBe(o.companyId);
      expect(row.site_id).toBe(site.siteId);
    }
  });

  it("logs the tokens of an AI failure, the billed calls included, and of a failure that made no call", async () => {
    const o = await limitedOrg();
    // Three calls answered (the first and two repairs) and nothing usable.
    const claude = createMockClaude([invalid(), invalid(), invalid()]);
    const outcome = await failed(createFor(o, NOW1, claude));
    expect(outcome.code).toBe("invalid_output");
    expect(outcome.usage?.calls).toBe(3);
    // The API refused: no call answered, so nothing was billed.
    const refused = await failed(
      createFor(
        o,
        later(NOW1, 5),
        createMockClaude([
          new ClaudeApiError("api_error", "401", {
            status: 401,
            retryable: false,
          }),
        ]),
      ),
    );
    expect(refused.code).toBe("api_error");

    const rows = await usageRows(o.org);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      calls: 3,
      input_tokens: outcome.usage!.inputTokens,
      output_tokens: outcome.usage!.outputTokens,
    });
    expect(rows[0].input_tokens).toBeGreaterThan(0);
    // The first write kept version 1 and so has a site, and the log knows it.
    expect(rows[0].site_id).toBe(outcome.site!.siteId);
    expect(rows[1]).toMatchObject({
      calls: 0,
      input_tokens: 0,
      output_tokens: 0,
    });
    expect(rows[1].finished_at).not.toBeNull();
  });

  it("logs the tokens of a call whose answer could not be saved because someone else saved first", async () => {
    const o = await limitedOrg();
    const site = (await ok(createFor(o, NOW1))).site;
    const inner = createMockClaude([whole()]);
    const racing: MockClaude = {
      ...inner,
      messages: {
        async create(params) {
          const latest = await current(site.siteId, o.org);
          await saveSite(db, {
            organisationId: o.org,
            siteId: site.siteId,
            baseVersion: latest.version,
            authorId: author,
            spec: latest.spec,
            changeSummary: "Someone else's save",
          });
          return inner.messages.create(params);
        },
      },
    };
    const outcome = await failed(
      runGeneration(asOrg(o, racing, later(NOW1, 5)), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 2,
      }),
    );
    expect(outcome.code).toBe("conflict");
    const rows = await usageRows(o.org);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      kind: "all",
      calls: 1,
      input_tokens: 812,
      output_tokens: 436,
    });
  });

  it("logs the tokens of a call whose text could not be stored at all", async () => {
    const o = await limitedOrg();
    const site = (await ok(createFor(o, NOW1))).site;
    const outcome = await failed(
      runGeneration(
        {
          ...asOrg(o, createMockClaude([whole()]), later(NOW1, 5)),
          // Saving a version fails; everything else works.
          actor: { ...o.actor, db: breaking(db, "site_versions", "insert") },
        },
        { kind: "all", siteId: site.siteId, baseVersion: 2 },
      ),
    );
    expect(outcome.code).toBe("save_failed");
    expect(outcome.usage).toEqual({
      inputTokens: 812,
      outputTokens: 436,
      calls: 1,
    });
    const rows = await usageRows(o.org);
    expect(rows[1]).toMatchObject({
      kind: "all",
      calls: 1,
      input_tokens: 812,
      output_tokens: 436,
    });
    expect((await history(site.siteId, o.org)).length).toBe(2);
  });

  it("does not change what the person sees when the log cannot be written: the site is saved, the row keeps counting its estimate, and the server log has a name only", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const o = await limitedOrg();
    const outcome = await ok(
      runGeneration(
        {
          ...asOrg(o, createMockClaude([whole()]), NOW1),
          actor: { ...o.actor, db: breaking(db, "ai_usage", "update") },
        },
        { kind: "create", answers: bakery() },
      ),
    );
    expect(outcome.site.version).toBe(2);
    const rows = await usageRows(o.org);
    expect(rows).toHaveLength(1);
    expect(rows[0].finished_at).toBeNull();
    expect(rows[0].reserved_tokens).toBe(12_000);
    expect(spy).toHaveBeenCalledWith(
      "[generation] usage_not_logged:",
      "UsageError",
    );
    expect(JSON.stringify(spy.mock.calls)).not.toContain("down (test)");
    spy.mockRestore();
  });

  it("logs nothing for what is refused before the AI is reached: no key, a stale version, no answers, a section that is not there, another organisation's company", async () => {
    const o = await limitedOrg();
    const site = (await ok(createFor(o, NOW1))).site;
    const before = (await usageRows(o.org)).length;
    const claude = createMockClaude([]);
    const at5 = later(NOW1, 5);
    expect(
      await runGeneration(asOrg(o, null, at5), {
        kind: "create",
        answers: bakery(),
      }),
    ).toEqual({ ok: false, code: "ai_not_set_up" });
    expect(
      (
        await failed(
          runGeneration(asOrg(o, claude, at5), {
            kind: "all",
            siteId: site.siteId,
            baseVersion: 1,
          }),
        )
      ).code,
    ).toBe("conflict");
    expect(
      (
        await failed(
          runGeneration(asOrg(o, claude, at5), {
            kind: "section",
            siteId: site.siteId,
            baseVersion: 2,
            sectionId: "sec_nope",
          }),
        )
      ).code,
    ).toBe("section_not_found");
    const noAnswers = await fixtures.rawSite({
      organisationId: o.org,
      companyId: o.companyId,
      authorId: author,
      versions: [
        {
          version: 1,
          spec: {
            ...validSpec(),
            source: {
              origin: "questionnaire",
              questionnaireAnswers: { businessName: "Old" },
            },
          },
        },
      ],
    });
    expect(
      (
        await failed(
          runGeneration(asOrg(o, claude, at5), {
            kind: "all",
            siteId: noAnswers,
            baseVersion: 1,
          }),
        )
      ).code,
    ).toBe("no_answers");
    expect(
      (
        await failed(
          runGeneration(
            asOrg(o, claude, at5, {
              actor: { ...o.actor, companyId: otherCompany },
            }),
            { kind: "create", answers: bakery() },
          ),
        )
      ).code,
    ).toBe("not_allowed");
    expect(claude.calls).toHaveLength(0);
    expect(await usageRows(o.org)).toHaveLength(before);
    // Nothing was reserved against the other organisation's company either.
    const { rows } = await withPg((pg) =>
      pg.query("select id from public.ai_usage where company_id = $1", [
        otherCompany,
      ]),
    );
    expect(rows).toEqual([]);
  });
});

describe("the limits (P3.7)", () => {
  const NOW1 = at("2032-02-10T10:00:00.000Z");

  it("the daily limit refuses the next first write: no site, no AI call, nothing logged, and the person is told", async () => {
    const o = await limitedOrg({ aiRequestsPerDay: 1 });
    await ok(createFor(o, NOW1));
    const claude = createMockClaude([]);
    const outcome = await runGeneration(asOrg(o, claude, later(NOW1, 5)), {
      kind: "create",
      answers: bakery(),
    });
    // No site in the outcome: the answers were not saved, so they stay on the page.
    expect(outcome).toEqual({ ok: false, code: "limit_day" });
    expect(claude.calls).toHaveLength(0);
    expect(await sitesOf(o.companyId)).toBe(1);
    expect(await usageRows(o.org)).toHaveLength(1);
  });

  it("a limit of 0 turns the AI off for the organisation", async () => {
    const o = await limitedOrg({ aiRequestsPerDay: 0 });
    const claude = createMockClaude([]);
    expect(await createFor(o, NOW1, claude)).toEqual({
      ok: false,
      code: "limit_day",
    });
    expect(claude.calls).toHaveLength(0);
    expect(await sitesOf(o.companyId)).toBe(0);
  });

  it("the monthly token limit refuses a rewrite at the limit and allows one just under it; a limit refusal leaves the site as it was", async () => {
    // One whole site used 1,248 tokens.
    const exact = await limitedOrg({ aiTokensPerMonth: 1248 });
    const site = (await ok(createFor(exact, NOW1))).site;
    const claude = createMockClaude([]);
    const outcome = await failed(
      runGeneration(asOrg(exact, claude, later(NOW1, 5)), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 2,
      }),
    );
    expect(outcome.code).toBe("limit_month");
    // The site is still shown, at the version the person has.
    expect(outcome.site?.version).toBe(2);
    expect(claude.calls).toHaveLength(0);
    expect((await history(site.siteId, exact.org)).length).toBe(2);

    const roomy = await limitedOrg({ aiTokensPerMonth: 1249 });
    const site2 = (await ok(createFor(roomy, NOW1))).site;
    const again = await ok(
      runGeneration(asOrg(roomy, createMockClaude([whole()]), later(NOW1, 5)), {
        kind: "all",
        siteId: site2.siteId,
        baseVersion: 2,
      }),
    );
    expect(again.site.version).toBe(3);
  });

  it("the per-site limit refuses a rewrite of that site but not of another", async () => {
    const o = await limitedOrg({ aiSiteRequestsPerHour: 1 });
    const first = (await ok(createFor(o, NOW1))).site;
    const second = (await ok(createFor(o, later(NOW1, 1)))).site;
    const claude = createMockClaude([]);
    const outcome = await failed(
      runGeneration(asOrg(o, claude, later(NOW1, 5)), {
        kind: "section",
        siteId: first.siteId,
        baseVersion: 2,
        sectionId: "sec_home_hero",
      }),
    );
    expect(outcome.code).toBe("limit_site");
    expect(outcome.site?.version).toBe(2);
    expect(claude.calls).toHaveLength(0);
    // The other site had its own one request in the hour too, so it is also at its limit...
    expect(
      (
        await failed(
          runGeneration(asOrg(o, claude, later(NOW1, 5)), {
            kind: "all",
            siteId: second.siteId,
            baseVersion: 2,
          }),
        )
      ).code,
    ).toBe("limit_site");
    // ...and an hour later (plus a moment) both are free again.
    const free = await ok(
      runGeneration(
        asOrg(
          o,
          createMockClaude([loadClaudeFixture("section-hero")]),
          later(NOW1, 61),
        ),
        {
          kind: "section",
          siteId: first.siteId,
          baseVersion: 2,
          sectionId: "sec_home_hero",
        },
      ),
    );
    expect(free.site.version).toBe(3);
  });

  it("lets the window pass: the daily limit lifts at midnight UTC and the monthly one on the first", async () => {
    const day = await limitedOrg({ aiRequestsPerDay: 1 });
    const lateEvening = at("2032-03-10T23:59:00.000Z");
    await ok(createFor(day, lateEvening));
    expect(
      (
        await createFor(
          day,
          at("2032-03-10T23:59:59.999Z"),
          createMockClaude([]),
        )
      ).ok,
    ).toBe(false);
    await ok(createFor(day, at("2032-03-11T00:00:00.000Z")));

    const month = await limitedOrg({ aiTokensPerMonth: 1000 });
    await ok(createFor(month, at("2032-04-30T23:59:00.000Z")));
    expect(
      await createFor(
        month,
        at("2032-04-30T23:59:59.999Z"),
        createMockClaude([]),
      ),
    ).toEqual({ ok: false, code: "limit_month" });
    await ok(createFor(month, at("2032-05-01T00:00:00.000Z")));
  });

  it("counts each organisation on its own", async () => {
    const a = await limitedOrg({ aiRequestsPerDay: 1 });
    const b = await limitedOrg({ aiRequestsPerDay: 1 });
    await ok(createFor(a, NOW1));
    // A is at its limit; B has not used anything.
    expect((await createFor(a, later(NOW1, 1), createMockClaude([]))).ok).toBe(
      false,
    );
    await ok(createFor(b, later(NOW1, 1)));
  });

  it("refuses a second request for a site that is being written, without calling the AI, and does not disturb the first", async () => {
    const o = await limitedOrg();
    const site = (await ok(createFor(o, NOW1))).site;
    const secondClaude = createMockClaude([]);
    let second: GenerationOutcome | undefined;
    const inner = createMockClaude([whole()]);
    const slow: MockClaude = {
      ...inner,
      messages: {
        async create(params) {
          // A second tab asks while this call is in flight.
          second = await runGeneration(asOrg(o, secondClaude, later(NOW1, 6)), {
            kind: "all",
            siteId: site.siteId,
            baseVersion: 2,
          });
          return inner.messages.create(params);
        },
      },
    };
    const first = await ok(
      runGeneration(asOrg(o, slow, later(NOW1, 5)), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 2,
      }),
    );
    expect(first.site.version).toBe(3);
    expect(second).toMatchObject({ ok: false, code: "busy" });
    expect(secondClaude.calls).toHaveLength(0);
    // The refused request left nothing behind, and once the first is done the site is free.
    expect(await usageRows(o.org)).toHaveLength(2);
    await ok(
      runGeneration(asOrg(o, createMockClaude([whole()]), later(NOW1, 7)), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: 3,
      }),
    );
  });

  it("when two first writes start together under a limit of one, at most one is written", async () => {
    const o = await limitedOrg({ aiRequestsPerDay: 1 });
    const outcomes = await Promise.all(
      [1, 2, 3].map(() => createFor(o, NOW1, createMockClaude([whole()]))),
    );
    expect(outcomes.filter((x) => x.ok).length).toBeLessThanOrEqual(1);
    for (const x of outcomes) if (!x.ok) expect(x.code).toBe("limit_day");
    // The log counts what ran, and nothing else.
    const counted = (await usageRows(o.org)).filter((r) => r.calls > 0);
    expect(counted.length).toBe(outcomes.filter((x) => x.ok).length);
    expect(await sitesOf(o.companyId)).toBe(counted.length);
  });
});

describe("the server log", () => {
  it("is quiet for expected failures", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await runGeneration(deps(null), { kind: "nope" });
    await runGeneration(deps(null), { kind: "create", answers: bakery() });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

// P3.15: saving the answers needs no AI, and writing is a second step on the
// saved site, never a second site.
describe("save, then write", () => {
  it("saves version 1 with no AI and no key, and logs no usage", async () => {
    const before = await siteCount();
    const outcome = await ok(
      runGeneration(deps(null), { kind: "save", answers: bakery() }),
    );
    expect(outcome.did).toBe("save");
    expect(outcome.site.version).toBe(1);
    expect(outcome.usage).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      calls: 0,
    });
    expect(await siteCount()).toBe((before ?? 0) + 1);
    expect(await history(outcome.site.siteId)).toEqual([
      [1, "Created from the questionnaire"],
    ]);
    const { count } = await db
      .from("ai_usage")
      .select("id", { count: "exact", head: true })
      .eq("site_id", outcome.site.siteId);
    expect(count).toBe(0);
  });

  it("writes the text on the saved site as version 2, as a first write, and makes no second site", async () => {
    const saved = await ok(
      runGeneration(deps(null), { kind: "save", answers: bakery() }),
    );
    const before = await siteCount();
    const claude = createMockClaude([whole()]);
    const written = await ok(
      runGeneration(deps(claude), {
        kind: "write",
        siteId: saved.site.siteId,
        baseVersion: saved.site.version,
      }),
    );
    expect(written.did).toBe("create");
    expect(written.site.version).toBe(2);
    expect(await siteCount()).toBe(before);
    expect(await history(saved.site.siteId)).toEqual([
      [2, "Wrote the site with AI"],
      [1, "Created from the questionnaire"],
    ]);
    // The first write is logged as a first write, on this site.
    const { data } = await db
      .from("ai_usage")
      .select("kind, site_id")
      .eq("site_id", saved.site.siteId);
    expect(data).toEqual([{ kind: "create", site_id: saved.site.siteId }]);
  });

  it("without a key, write says so and leaves the saved answers exactly as they were", async () => {
    const saved = await ok(
      runGeneration(deps(null), { kind: "save", answers: bakery() }),
    );
    expect(
      await failed(
        runGeneration(deps(null), {
          kind: "write",
          siteId: saved.site.siteId,
          baseVersion: 1,
        }),
      ),
    ).toMatchObject({ code: "ai_not_set_up" });
    expect(await history(saved.site.siteId)).toEqual([
      [1, "Created from the questionnaire"],
    ]);
  });

  it("refuses a write from a version that is no longer the latest, before the AI is called", async () => {
    const saved = await ok(
      runGeneration(deps(null), { kind: "save", answers: bakery() }),
    );
    const claude = createMockClaude([whole()]);
    const outcome = await failed(
      runGeneration(deps(claude), {
        kind: "write",
        siteId: saved.site.siteId,
        baseVersion: 7,
      }),
    );
    expect(outcome.code).toBe("conflict");
    expect(claude.calls).toHaveLength(0);
  });

  it("refuses a write on another organisation's site", async () => {
    const saved = await ok(
      runGeneration(deps(null), { kind: "save", answers: bakery() }),
    );
    const outcome = await failed(
      runGeneration(
        deps(createMockClaude([whole()]), {
          actor: {
            db,
            organisationId: otherOrg,
            companyId: otherCompany,
            authorId: author,
          },
        }),
        {
          kind: "write",
          siteId: saved.site.siteId,
          baseVersion: 1,
        },
      ),
    );
    expect(["not_found", "not_allowed"]).toContain(outcome.code);
  });
});
