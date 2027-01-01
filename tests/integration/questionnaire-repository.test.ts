import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createSiteFromAnswers,
  getQuestionnaireAnswers,
  saveQuestionnaireAnswers,
} from "@/crm/questionnaire-repository";
import {
  getSite,
  getVersion,
  listVersions,
  saveSite,
} from "@/crm/site-repository";
import { SiteRepositoryError } from "@/crm/sites";
import { diffSpecs, questionnaireAnswersSchema } from "@/spec";
import bakery from "../fixtures/questionnaire/bakery.json";
import minimal from "../fixtures/questionnaire/minimal.json";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P3.2 against the real local database: the answers are stored in the spec,
// versioned with the site, and read back for re-generation. Writes are
// committed and removed by `SiteFixtures` in `afterAll`.

const fixtures = new SiteFixtures();
const db = serviceDb();
let company: string;
let author: string;

beforeAll(async () => {
  company = await fixtures.company();
  author = await fixtures.author();
});
afterAll(() => fixtures.cleanup());

const base = () => ({
  organisationId: AGENCY_ID,
  companyId: company,
  authorId: author,
});

describe("createSiteFromAnswers", () => {
  it("saves the chosen Heritage design in the starter before any AI call", async () => {
    const answers = {
      ...bakery,
      brand: { ...bakery.brand, template: "heritage" },
    };
    const site = await createSiteFromAnswers(db, { ...base(), answers });
    const { current } = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.spec.design.template).toBe("heritage");
    expect(getAnswers(current.spec).brand.template).toBe("heritage");
  });

  it("stores the starter spec as version 1, with the answers in the source", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: bakery,
    });
    expect(site.current.version).toBe(1);
    expect(site.current.spec.meta).toMatchObject({
      id: site.id,
      name: "Fennel & Flour Bakery",
      status: "draft",
      updatedBy: author,
    });
    const { current } = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.spec.source).toEqual({
      origin: "questionnaire",
      questionnaireAnswers: questionnaireAnswersSchema.parse(bakery),
    });
    expect(current.spec.pages.map((p) => p.slug)).toEqual([
      "",
      "about",
      "services",
      "contact",
    ]);
    const history = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(history.map((v) => [v.version, v.changeSummary])).toEqual([
      [1, "Created from the questionnaire"],
    ]);
  });

  it("stores the answers as plain JSON that reads back identical (optional keys stay absent)", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: minimal,
    });
    const { answers } = await getQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(answers).toEqual(questionnaireAnswersSchema.parse(minimal));
    expect(answers?.business).not.toHaveProperty("tagline");
    expect(JSON.stringify(site.current.spec.source)).not.toContain("null");
  });

  it("refuses invalid answers before anything is written", async () => {
    const before = await countSites();
    const broken = { ...structuredClone(bakery), tone: { voices: ["rude"] } };
    const error = await createSiteFromAnswers(db, {
      ...base(),
      answers: broken,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SiteRepositoryError);
    expect((error as SiteRepositoryError).code).toBe("invalid");
    expect((error as SiteRepositoryError).issues[0]?.path).toEqual([
      "tone",
      "voices",
      0,
    ]);
    expect(await countSites()).toBe(before);
  });
});

describe("saveQuestionnaireAnswers", () => {
  it("reads old answers and saves optional business details", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: bakery,
    });
    const before = await getQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(before.answers?.business).not.toHaveProperty("address");
    const business = {
      ...bakery.business,
      address: "1 High Street, York",
      hours: "Mon–Fri: 9–5",
      facebook: "https://facebook.com/shop",
      currentWebsite: "https://example.com",
    };
    await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      baseVersion: 1,
      authorId: author,
      answers: { ...bakery, business },
    });
    const after = await getQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(after.answers?.business).toEqual(business);
  });

  it("saves new answers as the next version, changing only the source", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: bakery,
    });
    const edited = {
      ...structuredClone(bakery),
      brand: { ...bakery.brand, template: "heritage" },
    };
    edited.audience.description = "Everyone within walking distance.";
    const saved = await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      baseVersion: 1,
      authorId: author,
      answers: edited,
    });
    expect(saved.version).toBe(2);
    expect(saved.changeSummary).toBe("Updated the questionnaire answers");

    const v1 = await getVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      version: 1,
    });
    const v2 = await getVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      version: 2,
    });
    // The old answers are still in version 1: re-generation can be compared and restored.
    expect(getAnswers(v1.spec).audience.description).toBe(
      bakery.audience.description,
    );
    expect(getAnswers(v2.spec).audience.description).toBe(
      "Everyone within walking distance.",
    );
    expect(getAnswers(v2.spec).brand.template).toBe("heritage");
    expect(v2.spec.design.template).toBe(v1.spec.design.template);
    const diff = diffSpecs(v1.spec, v2.spec);
    expect(diff.source.map((c) => c.path.join("."))).toEqual([
      "questionnaireAnswers.audience.description",
      "questionnaireAnswers.brand.template",
      // The record of what the previous answers wrote (P3.27).
      "written",
    ]);
    expect(diff.pages).toEqual({
      added: [],
      removed: [],
      moved: [],
      changed: [],
    });
    expect(diff.design).toEqual([]);
  });

  it("keeps the link the buttons were written from, and takes a booking link in the answers (P3.24)", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: bakery,
    });
    const first = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    const link = "https://book.example/visit";
    await saveSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      baseVersion: 1,
      authorId: author,
      spec: {
        ...first.current.spec,
        source: { ...first.current.spec.source, buttonLink: link },
      },
    });
    const edited = structuredClone(bakery);
    Object.assign(edited.audience, {
      goals: ["book"],
      bookingLink: "https://book.example/new",
    });
    await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      baseVersion: 2,
      authorId: author,
      answers: edited,
    });
    const v3 = await getVersion(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      version: 3,
    });
    expect(v3.spec.source).toMatchObject({ buttonLink: link });
    expect(getAnswers(v3.spec).audience).toMatchObject({
      bookingLink: "https://book.example/new",
    });
  });

  it("refuses invalid answers and writes no version", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: minimal,
    });
    const error = await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
      baseVersion: 1,
      authorId: author,
      answers: { ...structuredClone(minimal), services: { items: [] } },
    }).catch((e: unknown) => e);
    expect((error as SiteRepositoryError).code).toBe("invalid");
    const history = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(history).toHaveLength(1);
  });

  it("reports a conflict when the answers were edited from an old version", async () => {
    const site = await createSiteFromAnswers(db, {
      ...base(),
      answers: minimal,
    });
    const args = {
      organisationId: AGENCY_ID,
      siteId: site.id,
      authorId: author,
      answers: minimal,
    };
    await saveQuestionnaireAnswers(db, { ...args, baseVersion: 1 });
    const error = await saveQuestionnaireAnswers(db, {
      ...args,
      baseVersion: 1,
    }).catch((e: unknown) => e);
    expect((error as SiteRepositoryError).code).toBe("conflict");
  });

  it("refuses a site that came from a URL, and a site of another organisation", async () => {
    const urlSpec = validSpec();
    (urlSpec.source as Record<string, unknown>) = {
      origin: "url",
      sourceUrl: "https://old.example/",
    };
    const urlSite = await fixtures.rawSite({
      companyId: company,
      authorId: author,
      versions: [{ version: 1, spec: urlSpec }],
    });
    const error = await saveQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: urlSite,
      baseVersion: 1,
      authorId: author,
      answers: minimal,
    }).catch((e: unknown) => e);
    expect((error as SiteRepositoryError).code).toBe("invalid");
    expect(
      await getQuestionnaireAnswers(db, {
        organisationId: AGENCY_ID,
        siteId: urlSite,
      }),
    ).toEqual({ answers: null, version: 1 });

    const mine = await createSiteFromAnswers(db, {
      ...base(),
      answers: minimal,
    });
    const otherOrg = await fixtures.organisation();
    const foreign = await saveQuestionnaireAnswers(db, {
      organisationId: otherOrg,
      siteId: mine.id,
      baseVersion: 1,
      authorId: author,
      answers: minimal,
    }).catch((e: unknown) => e);
    expect((foreign as SiteRepositoryError).code).toBe("not_found");
  });
});

describe("a site saved before the answers had a shape", () => {
  it("still opens, and has no answers to regenerate from", async () => {
    const site = await fixtures.rawSite({
      companyId: company,
      authorId: author,
      versions: [{ version: 1, spec: validSpec() }],
    });
    const result = await getQuestionnaireAnswers(db, {
      organisationId: AGENCY_ID,
      siteId: site,
    });
    expect(result).toEqual({ answers: null, version: 1 });
  });
});

function getAnswers(spec: { source: { origin: string } }) {
  const source = spec.source as unknown as {
    questionnaireAnswers: ReturnType<typeof questionnaireAnswersSchema.parse>;
  };
  return source.questionnaireAnswers;
}

async function countSites(): Promise<number> {
  const { count } = await db
    .from("sites")
    .select("id", { count: "exact", head: true })
    .eq("company_id", company);
  return count ?? 0;
}
