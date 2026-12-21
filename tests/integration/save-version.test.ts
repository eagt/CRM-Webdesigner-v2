import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GenerationActor } from "@/crm/generation/actor";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, getSite, listVersions } from "@/crm/site-repository";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P4.7: saving a version from the editor, against the real local database.
// Every save is a new row; a stale base is refused and nothing is written;
// another organisation's site cannot be saved to.

const fixtures = new SiteFixtures();
const db = serviceDb();
let company: string;
let author: string;
let otherOrg: string;
let otherCompany: string;

beforeAll(async () => {
  company = await fixtures.company();
  author = await fixtures.author();
  // A save and a restore need a role (P5.5): the actor is an administrator.
  await fixtures.member(AGENCY_ID, author, "admin");
  otherOrg = await fixtures.organisation();
  otherCompany = await fixtures.company(otherOrg);
});
afterAll(() => fixtures.cleanup());

const actor = (): GenerationActor => ({
  db,
  organisationId: AGENCY_ID,
  companyId: company,
  authorId: author,
});

async function newSite() {
  return createSite(db, {
    organisationId: AGENCY_ID,
    companyId: company,
    spec: validSpec(),
    authorId: author,
  });
}

const renamed = (spec: unknown, name: string) => {
  const copy = structuredClone(spec) as { meta: { name: string } };
  copy.meta.name = name;
  return copy;
};

describe("saveVersionFor", () => {
  it("appends version 2 with the summary and the actor as author, and leaves version 1 as it was", async () => {
    const site = await newSite();
    const outcome = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "  New name  ",
      spec: renamed(site.current.spec, "Renamed"),
    });
    expect(outcome).toEqual({ ok: true, version: 2 });

    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions[0].changeSummary).toBe("New name");
    expect(versions[0].authorId).toBe(author);
    const current = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.current.spec.meta.name).toBe("Renamed");
    expect(current.current.spec.meta.version).toBe(2);
  });

  it("saves a version without a note", async () => {
    const site = await newSite();
    expect(
      await saveVersionFor(actor(), {
        siteId: site.id,
        baseVersion: 1,
        summary: "",
        spec: renamed(site.current.spec, "Updated"),
      }),
    ).toEqual({ ok: true, version: 2 });
    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions[0].changeSummary).toBe("");
  });

  it("refuses a stale base with the current version, and writes nothing", async () => {
    const site = await newSite();
    const first = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "First",
      spec: renamed(site.current.spec, "One"),
    });
    expect(first.ok).toBe(true);
    const stale = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "Second, from the old version",
      spec: renamed(site.current.spec, "Two"),
    });
    expect(stale).toEqual({
      ok: false,
      reason: "conflict",
      currentVersion: 2,
    });
    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(
      (await getSite(db, { organisationId: AGENCY_ID, siteId: site.id }))
        .current.spec.meta.name,
    ).toBe("One");
  });

  it("two saves from the same base: one wins, the other is a conflict", async () => {
    const site = await newSite();
    const results = await Promise.all(
      ["A", "B"].map((name) =>
        saveVersionFor(actor(), {
          siteId: site.id,
          baseVersion: 1,
          summary: `By ${name}`,
          spec: renamed(site.current.spec, name),
        }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(
      results.filter((r) => !r.ok && r.reason === "conflict"),
    ).toHaveLength(1);
    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it("refuses a spec the schema does not accept, and writes nothing", async () => {
    const site = await newSite();
    const outcome = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "Broken",
      spec: { ...(site.current.spec as object), pages: "none" },
    });
    expect(outcome).toEqual({ ok: false, reason: "invalid" });
    expect(
      await listVersions(db, { organisationId: AGENCY_ID, siteId: site.id }),
    ).toHaveLength(1);
  });

  it("refuses another site's spec (meta.id must be this site's)", async () => {
    const site = await newSite();
    const other = await newSite();
    const outcome = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "Wrong site",
      spec: other.current.spec,
    });
    expect(outcome.ok).toBe(false);
    expect(
      await listVersions(db, { organisationId: AGENCY_ID, siteId: site.id }),
    ).toHaveLength(1);
  });

  it("cannot save to a site of another organisation", async () => {
    const site = await newSite();
    const outsider: GenerationActor = {
      db,
      organisationId: otherOrg,
      companyId: otherCompany,
      authorId: author,
    };
    const outcome = await saveVersionFor(outsider, {
      siteId: site.id,
      baseVersion: 1,
      summary: "Not mine",
      spec: renamed(site.current.spec, "Stolen"),
    });
    expect(outcome).toEqual({ ok: false, reason: "failed" });
    expect(
      await listVersions(db, { organisationId: AGENCY_ID, siteId: site.id }),
    ).toHaveLength(1);
  });

  it("an unknown site is a plain failure", async () => {
    const outcome = await saveVersionFor(actor(), {
      siteId: "55555555-5555-4555-8555-555555555555",
      baseVersion: 1,
      summary: "Nobody home",
      spec: validSpec(),
    });
    expect(outcome.ok).toBe(false);
  });
});
