import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ClaudeApiError } from "@/ai";
import { runGeneration, type GenerationDeps } from "@/crm/generation/run";
import { retryRequest } from "@/crm/generation/state";
import type {
  GenerationOutcome,
  GenerationRequest,
} from "@/crm/generation/types";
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
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P3.6 against the real local database, with a mock Claude (no AI call is ever
// made): the whole path of the generation flow, what it saves and what it
// leaves alone. Writes are committed and removed by `SiteFixtures`.

const fixtures = new SiteFixtures();
const db = serviceDb();
let project: string;
let author: string;
let otherOrg: string;
let otherProject: string;

beforeAll(async () => {
  project = await fixtures.project();
  author = await fixtures.author();
  otherOrg = await fixtures.organisation();
  otherProject = await fixtures.project(otherOrg);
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
      projectId: project,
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

const history = async (siteId: string) =>
  (await listVersions(db, { organisationId: AGENCY_ID, siteId })).map(
    (v) => [v.version, v.changeSummary] as const,
  );

const siteCount = async () => {
  const { count } = await db
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq("project_id", project);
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

const current = async (siteId: string) =>
  (await getSite(db, { organisationId: AGENCY_ID, siteId })).current;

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
    expect(v1.source).toEqual(v2.source);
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
    ).toEqual(["hero", "footer"]);
    // The screen can list what to rewrite.
    expect(
      outcome.site.pages.flatMap((p) => p.sections.map((s) => s.type)),
    ).toEqual(["hero", "about", "services", "contact"]);
  });

  it("tells the person what the plan warned about", async () => {
    const answers = edited(minimal(), (a) => {
      a.pages.wanted = ["home", "contact"];
    });
    const claude = createMockClaude([wholeMinimal()]);
    const outcome = await ok(
      runGeneration(deps(claude), { kind: "create", answers }),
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

      // "Try again": the whole site, on the same site, no second one.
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

  it("a project that is not in the person's organisation writes nothing and costs nothing", async () => {
    const claude = createMockClaude([]);
    const outcome = await failed(
      runGeneration(
        deps(claude, {
          actor: {
            db,
            organisationId: AGENCY_ID,
            projectId: otherProject,
            authorId: author,
          },
        }),
        { kind: "create", answers: bakery() },
      ),
    );
    expect(outcome.code).toBe("not_found");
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
      projectId: project,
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
      projectId: otherProject,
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
      projectId: project,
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

describe("the server log", () => {
  it("is quiet for expected failures", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await runGeneration(deps(null), { kind: "nope" });
    await runGeneration(deps(null), { kind: "create", answers: bakery() });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
