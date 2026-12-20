import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany, setSectionGrants } from "@/crm/access";
import { readAnswersFor, saveAnswersFor } from "@/crm/edit-answers";
import type { GenerationActor } from "@/crm/generation/actor";
import { createSiteFromAnswers } from "@/crm/questionnaire-repository";
import { listVersions, saveSite } from "@/crm/site-repository";
import { siteSpecSchema } from "@/spec";
import { bakery, edited } from "../ai/helpers";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// X.3a: who may read and who may save a stored site's answers, with real
// memberships, assignments and section grants. Reading needs the right to see
// the site; saving needs the right to change its site-wide content, as a save
// from the editor does.

const fixtures = new SiteFixtures();
const db = serviceDb();

type Person =
  | "admin"
  | "team"
  | "limited"
  | "unassigned"
  | "client"
  | "otherClient"
  | "nobody"
  | "outsider";

let org: string;
let otherOrg: string;
let company: string;
let otherCompany: string;
const people = {} as Record<Person, string>;

const actor = (who: Person): GenerationActor => ({
  db,
  organisationId: who === "outsider" ? otherOrg : org,
  companyId: company,
  authorId: people[who],
});

beforeAll(async () => {
  for (const key of [
    "admin",
    "team",
    "limited",
    "unassigned",
    "client",
    "otherClient",
    "nobody",
    "outsider",
  ] as const) {
    people[key] = await fixtures.author();
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, people.admin, "admin");
  for (const who of ["team", "limited", "unassigned"] as const) {
    await fixtures.member(org, people[who], "team");
  }
  for (const who of ["client", "otherClient"] as const) {
    await fixtures.member(org, people[who], "client");
  }
  await fixtures.member(otherOrg, people.outsider, "admin");
  company = await fixtures.company(org);
  otherCompany = await fixtures.company(org);
  for (const who of ["team", "limited", "client"] as const) {
    await assignToCompany(db, {
      organisationId: org,
      companyId: company,
      userId: people[who],
    });
  }
  await assignToCompany(db, {
    organisationId: org,
    companyId: otherCompany,
    userId: people.otherClient,
  });
});
afterAll(() => fixtures.cleanup());

const newSite = () =>
  createSiteFromAnswers(db, {
    organisationId: org,
    companyId: company,
    authorId: people.admin,
    answers: bakery(),
  });

const renamed = () =>
  edited(bakery(), (a) => {
    a.business.name = "Fennel & Flour, Reborn";
  });

const versions = async (siteId: string) =>
  (await listVersions(db, { organisationId: org, siteId })).map(
    (v) => v.version,
  );

const save = (who: Person, siteId: string) =>
  saveAnswersFor(actor(who), { siteId, baseVersion: 1, answers: renamed() });

describe("readAnswersFor", () => {
  it.each(["admin", "team", "limited", "client"] as const)(
    "lets %s read",
    async (who) => {
      const site = await newSite();
      expect(await readAnswersFor(actor(who), { siteId: site.id })).toEqual({
        ok: true,
        version: 1,
        answers: bakery(),
      });
    },
  );

  it.each(["unassigned", "otherClient", "nobody", "outsider"] as const)(
    "answers not-found to %s",
    async (who) => {
      const site = await newSite();
      expect(await readAnswersFor(actor(who), { siteId: site.id })).toEqual({
        ok: false,
        reason: "not-found",
      });
    },
  );
});

describe("saveAnswersFor", () => {
  it.each(["admin", "team"] as const)("lets %s save", async (who) => {
    const site = await newSite();
    expect(await save(who, site.id)).toMatchObject({
      ok: true,
      site: { version: 2 },
    });
    expect(await versions(site.id)).toEqual([2, 1]);
  });

  it.each([
    "client",
    "unassigned",
    "otherClient",
    "nobody",
    "outsider",
  ] as const)("answers not-found to %s and writes nothing", async (who) => {
    const site = await newSite();
    expect(await save(who, site.id)).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await versions(site.id)).toEqual([1]);
  });

  it("refuses a team member limited to some sections, writing nothing", async () => {
    const site = await newSite();
    const withSections = siteSpecSchema.parse(validSpec());
    await saveSite(db, {
      organisationId: org,
      siteId: site.id,
      baseVersion: 1,
      authorId: people.admin,
      spec: {
        ...withSections,
        meta: { ...withSections.meta, id: site.id, version: 1 },
        source: site.current.spec.source,
      },
    });
    await setSectionGrants(db, {
      organisationId: org,
      companyId: company,
      siteId: site.id,
      userId: people.limited,
      sectionIds: [withSections.pages[0].sections[0].id],
    });
    expect(
      await saveAnswersFor(actor("limited"), {
        siteId: site.id,
        baseVersion: 2,
        answers: renamed(),
      }),
    ).toEqual({ ok: false, reason: "not-found" });
    expect(await versions(site.id)).toEqual([2, 1]);
  });

  it("does not say whether a refused caller's version was stale", async () => {
    const site = await newSite();
    expect(await save("admin", site.id)).toMatchObject({ ok: true });
    expect(await save("client", site.id)).toEqual({
      ok: false,
      reason: "not-found",
    });
  });
});
