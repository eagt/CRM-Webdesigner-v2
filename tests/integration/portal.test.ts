import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany } from "@/crm/access";
import { archiveCompany, archiveSite } from "@/crm/archive";
import {
  listViewableCompanies,
  loadCompanyView,
  mayViewCompany,
} from "@/crm/portal/companies";
import type { Viewer } from "@/crm/portal/viewer";
import { createSiteFromAnswers } from "@/crm/questionnaire-repository";
import { saveSite } from "@/crm/site-repository";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";

// P6.1: what the client portal reads, for every role plus a person of another
// organisation. Real database; nothing here writes except the fixtures.

const fixtures = new SiteFixtures();
const db = serviceDb();
const answers: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
    "utf8",
  ),
);

let org: string;
let otherOrg: string;
let companyA: string; // team and client assigned, a site with 3 versions
let companyB: string; // nobody but the admin, a site
let companyEmpty: string; // client assigned, no site yet
let companyOther: string; // the other organisation
let siteA: string;
let siteB: string;
let who: Record<"admin" | "team" | "teamOff" | "client" | "outsider", Viewer>;

const viewer = (userId: string, role: Viewer["role"], organisationId = org) =>
  ({ db, organisationId, userId, role }) satisfies Viewer;

beforeAll(async () => {
  const [admin, team, teamOff, client, outsider] = await Promise.all(
    Array.from({ length: 5 }, () => fixtures.author()),
  );
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, teamOff, "team");
  await fixtures.member(org, client, "client");
  await fixtures.member(otherOrg, outsider, "admin");
  companyA = await fixtures.company(org);
  companyB = await fixtures.company(org);
  companyEmpty = await fixtures.company(org);
  companyOther = await fixtures.company(otherOrg);
  for (const userId of [team, client]) {
    await assignToCompany(db, {
      organisationId: org,
      companyId: companyA,
      userId,
    });
  }
  await assignToCompany(db, {
    organisationId: org,
    companyId: companyEmpty,
    userId: client,
  });
  const make = async (companyId: string) =>
    createSiteFromAnswers(db, {
      organisationId: org,
      companyId,
      authorId: admin,
      answers,
    });
  const a = await make(companyA);
  siteA = a.id;
  const v2 = await saveSite(db, {
    organisationId: org,
    siteId: siteA,
    baseVersion: 1,
    spec: a.current.spec,
    authorId: admin,
    changeSummary: "Second",
  });
  await saveSite(db, {
    organisationId: org,
    siteId: siteA,
    baseVersion: 2,
    spec: v2.spec,
    authorId: team,
    changeSummary: "Third",
  });
  siteB = (await make(companyB)).id;
  who = {
    admin: viewer(admin, "admin"),
    team: viewer(team, "team"),
    teamOff: viewer(teamOff, "team"),
    client: viewer(client, "client"),
    outsider: viewer(outsider, "admin", otherOrg),
  };
});
afterAll(() => fixtures.cleanup());

describe("listViewableCompanies", () => {
  const names = async (v: Viewer) => {
    const out = await listViewableCompanies(v);
    if (!out.ok) throw new Error("listing failed");
    return out.companies.map((p) => p.id).sort();
  };

  it("an administrator sees every live company of their organisation", async () => {
    expect(await names(who.admin)).toEqual(
      [companyA, companyB, companyEmpty].sort(),
    );
  });
  it("a team member and a client see only the companies they are on", async () => {
    expect(await names(who.team)).toEqual([companyA]);
    expect(await names(who.client)).toEqual([companyA, companyEmpty].sort());
    expect(await names(who.teamOff)).toEqual([]);
  });
  it("another organisation's administrator sees only their own", async () => {
    expect(await names(who.outsider)).toEqual([companyOther]);
  });
});

describe("loadCompanyView", () => {
  it("shows the latest version and the history, newest first, to a client", async () => {
    const out = await loadCompanyView(who.client, { companyId: companyA });
    if (!out.ok || !out.site) throw new Error("expected a site");
    expect(out.company.id).toBe(companyA);
    expect(out.site.id).toBe(siteA);
    expect(out.site.latestVersion).toBe(3);
    expect(out.site.shownVersion).toBe(3);
    expect(out.site.history.map((h) => h.version)).toEqual([3, 2, 1]);
    expect(out.site.history[1].summary).toBe("Second");
    expect(out.site.spec.meta.version).toBe(3);
    expect(out.versionMissing).toBe(false);
  });

  it("shows an older version when asked, and says so when it does not exist", async () => {
    const old = await loadCompanyView(who.client, {
      companyId: companyA,
      version: 1,
    });
    if (!old.ok || !old.site) throw new Error("expected a site");
    expect(old.site.shownVersion).toBe(1);
    expect(old.site.latestVersion).toBe(3);
    expect(old.site.spec.meta.version).toBe(1);

    const missing = await loadCompanyView(who.client, {
      companyId: companyA,
      version: 99,
    });
    if (!missing.ok || !missing.site) throw new Error("expected a site");
    expect(missing.site.shownVersion).toBe(3);
    expect(missing.versionMissing).toBe(true);
  });

  it("a company with no site yet is shown with site null", async () => {
    const out = await loadCompanyView(who.client, { companyId: companyEmpty });
    expect(out).toMatchObject({ ok: true, site: null, sites: [] });
  });

  it("an administrator and an assigned team member may look", async () => {
    for (const v of [who.admin, who.team]) {
      expect((await loadCompanyView(v, { companyId: companyA })).ok).toBe(true);
    }
    expect((await loadCompanyView(who.admin, { companyId: companyB })).ok).toBe(
      true,
    );
  });

  it("refuses with 'not found' a company the person is not on, one of another organisation and one that is not a company", async () => {
    const refused = [
      await loadCompanyView(who.client, { companyId: companyB }),
      await loadCompanyView(who.team, { companyId: companyB }),
      await loadCompanyView(who.teamOff, { companyId: companyA }),
      await loadCompanyView(who.outsider, { companyId: companyA }),
      await loadCompanyView(who.admin, { companyId: companyOther }),
      await loadCompanyView(who.admin, {
        companyId: "00000000-0000-4000-8000-0000000000ff",
      }),
      await loadCompanyView(who.admin, { companyId: "not-a-uuid" }),
    ];
    for (const out of refused) {
      expect(out).toEqual({ ok: false, code: "not_found" });
    }
  });

  it("a site id of another company is ignored, so it cannot be used to read it", async () => {
    const out = await loadCompanyView(who.client, {
      companyId: companyA,
      siteId: siteB,
    });
    if (!out.ok || !out.site) throw new Error("expected a site");
    expect(out.site.id).toBe(siteA);
  });

  it("hides an archived site and an archived company", async () => {
    await archiveSite(db, { organisationId: org, siteId: siteB });
    const noSite = await loadCompanyView(who.admin, { companyId: companyB });
    expect(noSite).toMatchObject({ ok: true, site: null });
    await archiveCompany(db, { organisationId: org, companyId: companyB });
    expect(await loadCompanyView(who.admin, { companyId: companyB })).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("mayViewCompany", () => {
  it("follows the access rows", async () => {
    expect(await mayViewCompany(who.client, companyA)).toBe(true);
    expect(await mayViewCompany(who.client, companyEmpty)).toBe(true);
    expect(await mayViewCompany(who.teamOff, companyA)).toBe(false);
    expect(await mayViewCompany(who.admin, companyOther)).toBe(false);
  });
});
