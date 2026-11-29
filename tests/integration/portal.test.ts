import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToProject } from "@/crm/access";
import { archiveProject, archiveSite } from "@/crm/archive";
import {
  listViewableProjects,
  loadProjectView,
  mayViewProject,
} from "@/crm/portal/projects";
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
let projectA: string; // team and client assigned, a site with 3 versions
let projectB: string; // nobody but the admin, a site
let projectEmpty: string; // client assigned, no site yet
let projectOther: string; // the other organisation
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
  projectA = await fixtures.project(org);
  projectB = await fixtures.project(org);
  projectEmpty = await fixtures.project(org);
  projectOther = await fixtures.project(otherOrg);
  for (const userId of [team, client]) {
    await assignToProject(db, {
      organisationId: org,
      projectId: projectA,
      userId,
    });
  }
  await assignToProject(db, {
    organisationId: org,
    projectId: projectEmpty,
    userId: client,
  });
  const make = async (projectId: string) =>
    createSiteFromAnswers(db, {
      organisationId: org,
      projectId,
      authorId: admin,
      answers,
    });
  const a = await make(projectA);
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
  siteB = (await make(projectB)).id;
  who = {
    admin: viewer(admin, "admin"),
    team: viewer(team, "team"),
    teamOff: viewer(teamOff, "team"),
    client: viewer(client, "client"),
    outsider: viewer(outsider, "admin", otherOrg),
  };
});
afterAll(() => fixtures.cleanup());

describe("listViewableProjects", () => {
  const names = async (v: Viewer) => {
    const out = await listViewableProjects(v);
    if (!out.ok) throw new Error("listing failed");
    return out.projects.map((p) => p.id).sort();
  };

  it("an administrator sees every live project of their organisation", async () => {
    expect(await names(who.admin)).toEqual(
      [projectA, projectB, projectEmpty].sort(),
    );
  });
  it("a team member and a client see only the projects they are on", async () => {
    expect(await names(who.team)).toEqual([projectA]);
    expect(await names(who.client)).toEqual([projectA, projectEmpty].sort());
    expect(await names(who.teamOff)).toEqual([]);
  });
  it("another organisation's administrator sees only their own", async () => {
    expect(await names(who.outsider)).toEqual([projectOther]);
  });
});

describe("loadProjectView", () => {
  it("shows the latest version and the history, newest first, to a client", async () => {
    const out = await loadProjectView(who.client, { projectId: projectA });
    if (!out.ok || !out.site) throw new Error("expected a site");
    expect(out.project.id).toBe(projectA);
    expect(out.site.id).toBe(siteA);
    expect(out.site.latestVersion).toBe(3);
    expect(out.site.shownVersion).toBe(3);
    expect(out.site.history.map((h) => h.version)).toEqual([3, 2, 1]);
    expect(out.site.history[1].summary).toBe("Second");
    expect(out.site.spec.meta.version).toBe(3);
    expect(out.versionMissing).toBe(false);
  });

  it("shows an older version when asked, and says so when it does not exist", async () => {
    const old = await loadProjectView(who.client, {
      projectId: projectA,
      version: 1,
    });
    if (!old.ok || !old.site) throw new Error("expected a site");
    expect(old.site.shownVersion).toBe(1);
    expect(old.site.latestVersion).toBe(3);
    expect(old.site.spec.meta.version).toBe(1);

    const missing = await loadProjectView(who.client, {
      projectId: projectA,
      version: 99,
    });
    if (!missing.ok || !missing.site) throw new Error("expected a site");
    expect(missing.site.shownVersion).toBe(3);
    expect(missing.versionMissing).toBe(true);
  });

  it("a project with no site yet is shown with site null", async () => {
    const out = await loadProjectView(who.client, { projectId: projectEmpty });
    expect(out).toMatchObject({ ok: true, site: null, sites: [] });
  });

  it("an administrator and an assigned team member may look", async () => {
    for (const v of [who.admin, who.team]) {
      expect((await loadProjectView(v, { projectId: projectA })).ok).toBe(true);
    }
    expect((await loadProjectView(who.admin, { projectId: projectB })).ok).toBe(
      true,
    );
  });

  it("refuses with 'not found' a project the person is not on, one of another organisation and one that is not a project", async () => {
    const refused = [
      await loadProjectView(who.client, { projectId: projectB }),
      await loadProjectView(who.team, { projectId: projectB }),
      await loadProjectView(who.teamOff, { projectId: projectA }),
      await loadProjectView(who.outsider, { projectId: projectA }),
      await loadProjectView(who.admin, { projectId: projectOther }),
      await loadProjectView(who.admin, {
        projectId: "00000000-0000-4000-8000-0000000000ff",
      }),
      await loadProjectView(who.admin, { projectId: "not-a-uuid" }),
    ];
    for (const out of refused) {
      expect(out).toEqual({ ok: false, code: "not_found" });
    }
  });

  it("a site id of another project is ignored, so it cannot be used to read it", async () => {
    const out = await loadProjectView(who.client, {
      projectId: projectA,
      siteId: siteB,
    });
    if (!out.ok || !out.site) throw new Error("expected a site");
    expect(out.site.id).toBe(siteA);
  });

  it("hides an archived site and an archived project", async () => {
    await archiveSite(db, { organisationId: org, siteId: siteB });
    const noSite = await loadProjectView(who.admin, { projectId: projectB });
    expect(noSite).toMatchObject({ ok: true, site: null });
    await archiveProject(db, { organisationId: org, projectId: projectB });
    expect(await loadProjectView(who.admin, { projectId: projectB })).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("mayViewProject", () => {
  it("follows the access rows", async () => {
    expect(await mayViewProject(who.client, projectA)).toBe(true);
    expect(await mayViewProject(who.client, projectEmpty)).toBe(true);
    expect(await mayViewProject(who.teamOff, projectA)).toBe(false);
    expect(await mayViewProject(who.admin, projectOther)).toBe(false);
  });
});
