import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { latestVersionFor } from "@/crm/latest-version";
import type { GenerationActor } from "@/crm/generation/actor";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, listVersions } from "@/crm/site-repository";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P4.10: the editor's "has the site moved on?" read, and the stale save it
// protects, against the real local database.

const fixtures = new SiteFixtures();
const db = serviceDb();
let project: string;
let author: string;
let otherOrg: string;
let otherProject: string;

beforeAll(async () => {
  project = await fixtures.project();
  author = await fixtures.author();
  // A save and a restore need a role (P5.5): the actor is an administrator.
  await fixtures.member(AGENCY_ID, author, "admin");
  otherOrg = await fixtures.organisation();
  otherProject = await fixtures.project(otherOrg);
});
afterAll(() => fixtures.cleanup());

const actor = (): GenerationActor => ({
  db,
  organisationId: AGENCY_ID,
  projectId: project,
  authorId: author,
});

const renamed = (spec: unknown, name: string) => {
  const copy = structuredClone(spec) as { meta: { name: string } };
  copy.meta.name = name;
  return copy;
};

describe("latestVersionFor", () => {
  it("reads the newest version number, and follows a save", async () => {
    const site = await createSite(db, {
      organisationId: AGENCY_ID,
      projectId: project,
      spec: validSpec(),
      authorId: author,
    });
    expect(await latestVersionFor(actor(), { siteId: site.id })).toEqual({
      ok: true,
      version: 1,
    });
    await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "Someone else",
      spec: renamed(site.current.spec, "Theirs"),
    });
    expect(await latestVersionFor(actor(), { siteId: site.id })).toEqual({
      ok: true,
      version: 2,
    });
  });

  it("a save from the version the editor began at is still refused after the site moved, and writes nothing", async () => {
    const site = await createSite(db, {
      organisationId: AGENCY_ID,
      projectId: project,
      spec: validSpec(),
      authorId: author,
    });
    await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "First",
      spec: renamed(site.current.spec, "Theirs"),
    });
    const stale = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      summary: "Mine",
      spec: renamed(site.current.spec, "Mine"),
    });
    expect(stale).toEqual({ ok: false, reason: "conflict", currentVersion: 2 });
    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it("cannot read another organisation's site", async () => {
    const foreign = await createSite(db, {
      organisationId: otherOrg,
      projectId: otherProject,
      spec: validSpec(),
      authorId: author,
    });
    expect(await latestVersionFor(actor(), { siteId: foreign.id })).toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("refuses a request that is not a site id, and a site that does not exist", async () => {
    expect(await latestVersionFor(actor(), { siteId: "nope" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await latestVersionFor(actor(), {})).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(
      await latestVersionFor(actor(), {
        siteId: "00000000-0000-4000-8000-0000000000ff",
      }),
    ).toEqual({ ok: false, reason: "not-found" });
  });
});
