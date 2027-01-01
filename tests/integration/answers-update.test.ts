import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runGeneration, type GenerationDeps } from "@/crm/generation/run";
import type { GenerationOutcome } from "@/crm/generation/types";
import { saveQuestionnaireAnswers } from "@/crm/questionnaire-repository";
import { getSite, listVersions, saveSite } from "@/crm/site-repository";
import type { QuestionnaireAnswers, Review, Section, SiteSpec } from "@/spec";
import { bakery, edited, noSleep } from "../ai/helpers";
import {
  createMockClaude,
  loadClaudeFixture,
  type MockClaude,
} from "../mocks/claude";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";

// A changed answer reaches only the part of a stored site that a focused
// action rewrites: Write Again on the contact section, the hero and the call to
// action, and Update Footer Links (no AI). Against the real local database,
// with a mock Claude. What the team set by hand is kept and reported.

const fixtures = new SiteFixtures();
const db = serviceDb();
let company: string;
let author: string;
beforeAll(async () => {
  company = await fixtures.company();
  author = await fixtures.author();
  await fixtures.member(AGENCY_ID, author, "admin");
});
afterAll(() => fixtures.cleanup());

const NOW = new Date("2026-12-31T10:00:00.000Z");
const BOOK = "https://book.example/visit";
const FB = "https://facebook.com/example";

function deps(claude: MockClaude | null): GenerationDeps {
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
  };
}
async function ok(
  outcome: Promise<GenerationOutcome>,
): Promise<Extract<GenerationOutcome, { ok: true }>> {
  const result = await outcome;
  if (!result.ok) throw new Error(`Expected success, got ${result.code}`);
  return result;
}
const current = async (siteId: string) =>
  (await getSite(db, { organisationId: AGENCY_ID, siteId })).current;
const history = async (siteId: string) =>
  (await listVersions(db, { organisationId: AGENCY_ID, siteId })).map(
    (v) => [v.version, v.changeSummary] as const,
  );
const sectionById = (spec: SiteSpec, id: string): Section => {
  const found = spec.pages.flatMap((p) => p.sections).find((s) => s.id === id);
  if (!found) throw new Error(id);
  return found;
};
const primary = (section: Section) =>
  "primaryButton" in section.content
    ? section.content.primaryButton
    : undefined;

/** A written site (version 2), its answers then edited (version 3). */
async function siteWithNewAnswers(next: QuestionnaireAnswers) {
  const made = await ok(
    runGeneration(
      deps(createMockClaude([loadClaudeFixture("site-content-bakery")])),
      {
        kind: "create",
        answers: bakery(),
      },
    ),
  );
  const saved = await saveQuestionnaireAnswers(db, {
    organisationId: AGENCY_ID,
    siteId: made.site.siteId,
    baseVersion: made.site.version,
    authorId: author,
    answers: next,
  });
  return { siteId: made.site.siteId, version: saved.version };
}

const changed = () =>
  edited(bakery(), (a) => {
    a.business.address = "9 Low Road, Leeds";
    a.business.hours = "Mon–Fri: 8–6";
    a.business.facebook = FB;
    a.audience = { ...a.audience, goals: ["book"], bookingLink: BOOK };
  });

describe("Write Again uses the changed answers", () => {
  it("contact: new details in, the AI sees none of them, nothing else changes", async () => {
    const site = await siteWithNewAnswers(changed());
    const before = await current(site.siteId);
    const claude = createMockClaude([loadClaudeFixture("section-contact")]);
    const out = await ok(
      runGeneration(deps(claude), {
        kind: "section",
        siteId: site.siteId,
        baseVersion: site.version,
        sectionId: "sec_contact_contact",
      }),
    );
    expect(out.warnings).toEqual([]);
    const sent = JSON.stringify(claude.calls);
    for (const secret of ["Low Road", "Leeds", "8–6", FB, BOOK]) {
      expect(sent).not.toContain(secret);
    }
    const after = await current(site.siteId);
    expect(
      sectionById(after.spec, "sec_contact_contact").content,
    ).toMatchObject({
      address: "9 Low Road, Leeds",
      hours: [{ days: "Mon–Fri", time: "8–6" }],
    });
    for (const id of [
      "sec_home_hero",
      "sec_about_about",
      "sec_home_cta",
      "sec_home_footer",
    ]) {
      expect(sectionById(after.spec, id)).toEqual(sectionById(before.spec, id));
    }
    expect(after.spec.navigation).toEqual(before.spec.navigation);
  });

  it("hero then call to action: each button follows the link when its own section is written again", async () => {
    const site = await siteWithNewAnswers(changed());
    const hero = await ok(
      runGeneration(
        deps(createMockClaude([loadClaudeFixture("section-hero")])),
        {
          kind: "section",
          siteId: site.siteId,
          baseVersion: site.version,
          sectionId: "sec_home_hero",
        },
      ),
    );
    let spec = (await current(site.siteId)).spec;
    expect(primary(sectionById(spec, "sec_home_hero"))?.target).toEqual({
      kind: "external",
      url: BOOK,
    });
    expect(primary(sectionById(spec, "sec_home_cta"))?.target.kind).toBe(
      "page",
    );
    await ok(
      runGeneration(
        deps(createMockClaude([loadClaudeFixture("section-cta")])),
        {
          kind: "section",
          siteId: site.siteId,
          baseVersion: hero.site.version,
          sectionId: "sec_home_cta",
        },
      ),
    );
    spec = (await current(site.siteId)).spec;
    expect(primary(sectionById(spec, "sec_home_cta"))?.target).toEqual({
      kind: "external",
      url: BOOK,
    });
  });

  it("a target the team set by hand is kept, and the warning says so", async () => {
    const site = await siteWithNewAnswers(changed());
    const stored = (await current(site.siteId)).spec;
    const spec: SiteSpec = structuredClone(stored);
    const cta = sectionById(spec, "sec_home_cta");
    if (cta.type !== "cta") throw new Error("cta");
    cta.content.primaryButton.target = {
      kind: "external",
      url: "https://team.example/offer",
    };
    const saved = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      baseVersion: site.version,
      authorId: author,
      spec,
      changeSummary: "Set the button by hand",
    });
    const out = await ok(
      runGeneration(
        deps(createMockClaude([loadClaudeFixture("section-cta")])),
        {
          kind: "section",
          siteId: site.siteId,
          baseVersion: saved.version,
          sectionId: "sec_home_cta",
        },
      ),
    );
    expect(out.warnings.join(" ")).toMatch(/button/i);
    const after = (await current(site.siteId)).spec;
    expect(primary(sectionById(after, "sec_home_cta"))?.target).toEqual({
      kind: "external",
      url: "https://team.example/offer",
    });
  });
});

describe("Update Footer Links: no AI, only the footer menu", () => {
  it("adds the social links, saves one version, and a second run has nothing to do", async () => {
    const site = await siteWithNewAnswers(changed());
    const before = await current(site.siteId);
    const claude = createMockClaude([]);
    const out = await ok(
      runGeneration(deps(null), {
        kind: "footer",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    expect(claude.calls).toHaveLength(0);
    expect(out.did).toBe("footer");
    expect(out.usage).toEqual({ inputTokens: 0, outputTokens: 0, calls: 0 });
    expect(out.site.version).toBe(site.version + 1);
    const after = await current(site.siteId);
    expect(after.spec.navigation.footer).toContainEqual({
      label: "Facebook",
      target: { kind: "external", url: FB },
    });
    expect(after.spec.pages).toEqual(before.spec.pages);
    expect((await history(site.siteId))[0]?.[1]).toBe(
      "Updated the footer links",
    );

    const again = await ok(
      runGeneration(deps(null), {
        kind: "footer",
        siteId: site.siteId,
        baseVersion: out.site.version,
      }),
    );
    expect(again.site.version).toBe(out.site.version);
    expect(again.warnings.join(" ")).toMatch(/already/i);
  });

  it("is refused for a stale version, and for someone who may not write", async () => {
    const site = await siteWithNewAnswers(changed());
    const stale = await runGeneration(deps(null), {
      kind: "footer",
      siteId: site.siteId,
      baseVersion: site.version - 1,
    });
    expect(stale).toMatchObject({ ok: false, code: "conflict" });
    const stranger = await fixtures.author();
    const refused = await runGeneration(
      {
        ...deps(null),
        actor: {
          db,
          organisationId: AGENCY_ID,
          companyId: company,
          authorId: stranger,
        },
      },
      { kind: "footer", siteId: site.siteId, baseVersion: site.version },
    );
    expect(refused).toMatchObject({ ok: false, code: "not_allowed" });
  });
});

describe("Update Customer Reviews: no AI, only the reviews section (P3.25a)", () => {
  const SAM: Review = {
    quote: "Best bread.\nWorth the queue.",
    name: "Sam Lee",
    role: "Regular",
  };
  const PRIYA: Review = { quote: "Perfect cake.", name: "Priya N." };
  const withReviews = (reviews: Review[] | undefined) =>
    edited(bakery(), (a) => {
      if (reviews) a.proof = { reviews, reviewsAgreed: true };
    });

  async function madeWith(
    first: Review[] | undefined,
    next: QuestionnaireAnswers,
  ) {
    const claude = createMockClaude([
      loadClaudeFixture(
        first ? "site-content-bakery-reviews" : "site-content-bakery",
      ),
    ]);
    const made = await ok(
      runGeneration(deps(claude), {
        kind: "create",
        answers: withReviews(first),
      }),
    );
    // No review was sent to the AI.
    const sent = JSON.stringify(claude.calls);
    for (const r of first ?? []) {
      expect(sent).not.toContain(r.quote);
      expect(sent).not.toContain(r.name);
    }
    const saved = await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: made.site.siteId,
      baseVersion: made.site.version,
      authorId: author,
      answers: next,
    });
    return { siteId: made.site.siteId, version: saved.version };
  }
  const items = (spec: SiteSpec) => {
    const s = spec.pages
      .flatMap((p) => p.sections)
      .find((x) => x.type === "testimonials");
    return s?.type === "testimonials" ? s.content.items : undefined;
  };

  it("a whole-site write puts the reviews in unchanged, and the section follows a later edit in one version", async () => {
    const site = await madeWith([SAM], withReviews([SAM, PRIYA]));
    const before = await current(site.siteId);
    expect(items(before.spec)).toEqual([
      { quote: SAM.quote, author: SAM.name, role: SAM.role },
    ]);
    const out = await ok(
      runGeneration(deps(null), {
        kind: "reviews",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    expect(out.did).toBe("reviews");
    expect(out.usage).toEqual({ inputTokens: 0, outputTokens: 0, calls: 0 });
    expect(out.site.version).toBe(site.version + 1);
    const after = await current(site.siteId);
    expect(items(after.spec)).toEqual([
      { quote: SAM.quote, author: SAM.name, role: SAM.role },
      { quote: PRIYA.quote, author: PRIYA.name },
    ]);
    expect(after.spec.navigation).toEqual(before.spec.navigation);
    expect((await history(site.siteId))[0]?.[1]).toBe(
      "Updated the customer reviews",
    );
    const again = await ok(
      runGeneration(deps(null), {
        kind: "reviews",
        siteId: site.siteId,
        baseVersion: out.site.version,
      }),
    );
    expect(again.site.version).toBe(out.site.version);
    expect(again.warnings.join(" ")).toMatch(/already/i);
  });

  it("adds a reviews section to a site that had none, and removes it when every review is taken out", async () => {
    const site = await madeWith(undefined, withReviews([PRIYA]));
    const added = await ok(
      runGeneration(deps(null), {
        kind: "reviews",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    expect(items((await current(site.siteId)).spec)).toEqual([
      { quote: PRIYA.quote, author: PRIYA.name },
    ]);
    const cleared = await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      baseVersion: added.site.version,
      authorId: author,
      answers: withReviews(undefined),
    });
    await ok(
      runGeneration(deps(null), {
        kind: "reviews",
        siteId: site.siteId,
        baseVersion: cleared.version,
      }),
    );
    expect(items((await current(site.siteId)).spec)).toBeUndefined();
  });

  it("keeps a review the team changed, and says so", async () => {
    const site = await madeWith([SAM], withReviews([SAM, PRIYA]));
    const { spec } = await current(site.siteId);
    const hand = structuredClone(spec);
    for (const page of hand.pages) {
      for (const s of page.sections) {
        if (s.type === "testimonials")
          s.content.items[0]!.quote = "Typo fixed by hand.";
      }
    }
    const saved = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.siteId,
      baseVersion: site.version,
      authorId: author,
      spec: hand,
      changeSummary: "By hand",
    });
    const out = await ok(
      runGeneration(deps(null), {
        kind: "reviews",
        siteId: site.siteId,
        baseVersion: saved.version,
      }),
    );
    expect(out.warnings.join(" ")).toMatch(/changed by your team/i);
    expect(items((await current(site.siteId)).spec)?.[0]?.quote).toBe(
      "Typo fixed by hand.",
    );
  });

  it("is refused for a stale version, and for someone who may not write", async () => {
    const site = await madeWith([SAM], withReviews([SAM]));
    expect(
      await runGeneration(deps(null), {
        kind: "reviews",
        siteId: site.siteId,
        baseVersion: site.version - 1,
      }),
    ).toMatchObject({ ok: false, code: "conflict" });
    const stranger = await fixtures.author();
    expect(
      await runGeneration(
        {
          ...deps(null),
          actor: {
            db,
            organisationId: AGENCY_ID,
            companyId: company,
            authorId: stranger,
          },
        },
        { kind: "reviews", siteId: site.siteId, baseVersion: site.version },
      ),
    ).toMatchObject({ ok: false, code: "not_allowed" });
  });
});

describe("saving new answers takes a record of the old ones", () => {
  it("a site written before the record existed still follows a changed address", async () => {
    const made = await ok(
      runGeneration(
        deps(createMockClaude([loadClaudeFixture("site-content-bakery")])),
        {
          kind: "create",
          answers: edited(bakery(), (a) => {
            a.business.address = "1 High Street, York";
          }),
        },
      ),
    );
    // Make it an old site: no record.
    const { spec } = await current(made.site.siteId);
    const old = structuredClone(spec);
    if (old.source.origin !== "questionnaire") throw new Error("source");
    delete old.source.written;
    const saved = await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: made.site.siteId,
      baseVersion: made.site.version,
      authorId: author,
      spec: old,
      changeSummary: "Old site",
    });
    const next = await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: made.site.siteId,
      baseVersion: saved.version,
      authorId: author,
      answers: edited(bakery(), (a) => {
        a.business.address = "9 Low Road, Leeds";
      }),
    });
    await ok(
      runGeneration(
        deps(createMockClaude([loadClaudeFixture("section-contact")])),
        {
          kind: "section",
          siteId: made.site.siteId,
          baseVersion: next.version,
          sectionId: "sec_contact_contact",
        },
      ),
    );
    const after = (await current(made.site.siteId)).spec;
    expect(sectionById(after, "sec_contact_contact").content).toMatchObject({
      address: "9 Low Road, Leeds",
    });
  });
});
