import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GenerationActor } from "@/crm/generation/actor";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, getSite, listVersions } from "@/crm/site-repository";
import {
  compareVersionFor,
  HISTORY_PAGE_SIZE,
  listHistoryFor,
  restoreVersionFor,
} from "@/crm/version-history";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P4.8: the history from the editor, against the real local database: paging,
// the diff pair, restoring (a new version, history untouched), the stale-base
// refusal, and another organisation's site.

const fixtures = new SiteFixtures();
const db = serviceDb();
let project: string;
let author: string;
let otherOrg: string;

beforeAll(async () => {
  project = await fixtures.project();
  author = await fixtures.author();
  // A save and a restore need a role (P5.5): the actor is an administrator.
  await fixtures.member(AGENCY_ID, author, "admin");
  otherOrg = await fixtures.organisation();
});
afterAll(() => fixtures.cleanup());

const actor = (organisationId = AGENCY_ID): GenerationActor => ({
  db,
  organisationId,
  projectId: project,
  authorId: author,
});

/** A site with `versions` versions; version n is named "Name n". */
async function siteWith(versions: number) {
  const site = await createSite(db, {
    organisationId: AGENCY_ID,
    projectId: project,
    spec: validSpec(),
    authorId: author,
    changeSummary: "Created",
  });
  for (let n = 2; n <= versions; n++) {
    const spec = structuredClone(site.current.spec);
    spec.meta.name = `Name ${n}`;
    const saved = await saveVersionFor(actor(), {
      siteId: site.id,
      baseVersion: n - 1,
      summary: `Save ${n}`,
      spec,
    });
    expect(saved).toEqual({ ok: true, version: n });
  }
  return site;
}

describe("listHistoryFor", () => {
  it("pages newest first, with no repeats and a flag for more", async () => {
    const site = await siteWith(HISTORY_PAGE_SIZE + 5);
    const total = HISTORY_PAGE_SIZE + 5;
    const first = await listHistoryFor(actor(), { siteId: site.id });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.entries).toHaveLength(HISTORY_PAGE_SIZE);
    expect(first.entries[0].version).toBe(total);
    expect(first.hasMore).toBe(true);

    const before = first.entries[first.entries.length - 1].version;
    const second = await listHistoryFor(actor(), { siteId: site.id, before });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.entries.map((e) => e.version)).toEqual([5, 4, 3, 2, 1]);
    expect(second.hasMore).toBe(false);
    expect(second.entries[4].summary).toBe("Created");
  });

  it("exposes no spec and no author id", async () => {
    const site = await siteWith(2);
    const outcome = await listHistoryFor(actor(), { siteId: site.id });
    if (!outcome.ok) throw new Error("expected a list");
    expect(Object.keys(outcome.entries[0]).sort()).toEqual([
      "createdAt",
      "summary",
      "version",
    ]);
  });

  it("is not_found for another organisation's site", async () => {
    const site = await siteWith(2);
    expect(await listHistoryFor(actor(otherOrg), { siteId: site.id })).toEqual({
      ok: false,
      reason: "not-found",
    });
  });
});

describe("compareVersionFor", () => {
  it("gives a version and the one before it, and none before version 1", async () => {
    const site = await siteWith(3);
    const two = await compareVersionFor(actor(), {
      siteId: site.id,
      version: 3,
    });
    if (!two.ok) throw new Error("expected a pair");
    expect(two.spec.meta.name).toBe("Name 3");
    expect(two.previous?.version).toBe(2);
    expect(two.previous?.spec.meta.name).toBe("Name 2");

    const one = await compareVersionFor(actor(), {
      siteId: site.id,
      version: 1,
    });
    expect(one.ok && one.previous).toBeNull();
  });

  it("is not_found for a missing version and for another organisation", async () => {
    const site = await siteWith(2);
    expect(
      await compareVersionFor(actor(), { siteId: site.id, version: 9 }),
    ).toEqual({ ok: false, reason: "not-found" });
    expect(
      await compareVersionFor(actor(otherOrg), { siteId: site.id, version: 1 }),
    ).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("restoreVersionFor", () => {
  it("writes a new version that copies the old one and leaves history alone", async () => {
    const site = await siteWith(3);
    const outcome = await restoreVersionFor(actor(), {
      siteId: site.id,
      version: 1,
      baseVersion: 3,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.version).toBe(4);
    expect(outcome.spec.meta.version).toBe(4);
    expect(outcome.spec.meta.name).toBe(site.current.spec.meta.name);

    const rows = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(rows.map((r) => r.version)).toEqual([4, 3, 2, 1]);
    expect(rows[0].changeSummary).toBe("Restored version 1");
    expect(rows[0].authorId).toBe(author);
    expect(rows[1].changeSummary).toBe("Save 3");
    const current = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(current.current.version).toBe(4);
  });

  it("is refused with the current version when the site moved on, and writes nothing", async () => {
    const site = await siteWith(3);
    const outcome = await restoreVersionFor(actor(), {
      siteId: site.id,
      version: 1,
      baseVersion: 2,
    });
    expect(outcome).toEqual({
      ok: false,
      reason: "conflict",
      currentVersion: 3,
    });
    const rows = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(rows).toHaveLength(3);
  });

  it("cannot reach another organisation's site", async () => {
    const site = await siteWith(2);
    expect(
      await restoreVersionFor(actor(otherOrg), {
        siteId: site.id,
        version: 1,
        baseVersion: 2,
      }),
    ).toEqual({ ok: false, reason: "not-found" });
    const rows = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(rows).toHaveLength(2);
  });
});
