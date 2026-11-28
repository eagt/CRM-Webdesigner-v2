import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToProject } from "@/crm/access";
import { submitClientAnswers } from "@/crm/client-questionnaire";
import { runGeneration, type GenerationDeps } from "@/crm/generation/run";
import { getSite, listVersions } from "@/crm/site-repository";
import { noSleep } from "../ai/helpers";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";

// P5.10: the team writes the site from a client's answers. Who may start the
// AI is checked on the server first (an administrator, or a team member on the
// project; never a client), and the per-site limits and the one-at-a-time rule
// apply as they always did. Real database, a mock AI: no AI is ever called.

const fixtures = new SiteFixtures();
const db = serviceDb();
const answers: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
    "utf8",
  ),
);
const NOW = new Date("2032-03-10T10:00:00.000Z");
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

let org: string;
let otherOrg: string;
let project: string;
let admin: string;
let team: string;
let stranger: string;
let client: string;
let outsider: string;
let siteId: string;

const actor = (who: string, organisationId = org) => ({
  db,
  organisationId,
  projectId: project,
  authorId: who,
});
const deps = (
  who: string,
  claude: ReturnType<typeof createMockClaude> | null,
  at = NOW,
): GenerationDeps => ({
  actor: actor(who),
  ai: claude ? { client: claude } : null,
  now: at,
  sleep: noSleep,
});
const whole = () => loadClaudeFixture("site-content-bakery");
const usage = async () =>
  (
    await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.ai_usage where organisation_id = $1",
        [org],
      ),
    )
  ).rows[0].n as number;

beforeAll(async () => {
  admin = await fixtures.author();
  team = await fixtures.author();
  stranger = await fixtures.author();
  client = await fixtures.author();
  outsider = await fixtures.author();
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  // Daily limit of 2: one write by the team, one more, then refused.
  await fixtures.limits(org, { aiRequestsPerDay: 2 });
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, stranger, "team");
  await fixtures.member(org, client, "client");
  await fixtures.member(otherOrg, outsider, "admin");
  project = await fixtures.project(org);
  await assignToProject(db, {
    organisationId: org,
    projectId: project,
    userId: team,
  });
  await assignToProject(db, {
    organisationId: org,
    projectId: project,
    userId: client,
  });
  const sent = await submitClientAnswers(
    { db, organisationId: org, authorId: client },
    { projectId: project, answers },
  );
  if (!sent.ok)
    throw new Error(`the client's answers were not saved: ${sent.code}`);
  siteId = sent.siteId;
});
afterAll(() => fixtures.cleanup());

const request = (baseVersion: number) =>
  ({ kind: "all", siteId, baseVersion }) as const;

describe("who may start the AI (P5.10)", () => {
  it("refuses a client, a team member not on the project, and another organisation, before anything is spent", async () => {
    for (const who of [client, stranger]) {
      const claude = createMockClaude([]);
      expect(await runGeneration(deps(who, claude), request(1))).toEqual({
        ok: false,
        code: "not_allowed",
      });
      expect(claude.calls).toHaveLength(0);
    }
    // Another organisation's administrator: the site is not theirs to find.
    const claude = createMockClaude([]);
    const out = await runGeneration(
      { ...deps(outsider, claude), actor: actor(outsider, otherOrg) },
      request(1),
    );
    expect(out.ok).toBe(false);
    expect(claude.calls).toHaveLength(0);
    expect(await usage()).toBe(0);
    expect(
      (await getSite(db, { organisationId: org, siteId })).current.version,
    ).toBe(1);
  });

  it("refuses a client's section rewrite and first write too", async () => {
    const claude = createMockClaude([]);
    const section = await runGeneration(deps(client, claude), {
      kind: "section",
      siteId,
      baseVersion: 1,
      sectionId: "sec_home_hero",
    });
    expect(section).toEqual({ ok: false, code: "not_allowed" });
    const create = await runGeneration(deps(client, claude), {
      kind: "create",
      answers,
    });
    expect(create).toEqual({ ok: false, code: "not_allowed" });
    expect(claude.calls).toHaveLength(0);
    expect(await usage()).toBe(0);
  });

  it("shows the refused person nothing of the site", async () => {
    const out = await runGeneration(
      deps(client, createMockClaude([])),
      request(1),
    );
    expect(out).toEqual({ ok: false, code: "not_allowed" });
    expect("site" in out).toBe(false);
  });
});

describe("the team writes from the client's answers", () => {
  it("an assigned team member writes the site: version 2 on top of the client's version 1, logged against the site", async () => {
    const claude = createMockClaude([whole()]);
    const out = await runGeneration(deps(team, claude), request(1));
    expect(out.ok).toBe(true);
    expect(claude.calls.length).toBeGreaterThan(0);
    const versions = await listVersions(db, { organisationId: org, siteId });
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);
    const authors = await withPg((pg) =>
      pg.query(
        "select version, author_id from public.site_versions where site_id = $1 order by version",
        [siteId],
      ),
    );
    // Version 1 is the client's, version 2 the team member's.
    expect(authors.rows).toEqual([
      { version: 1, author_id: client },
      { version: 2, author_id: team },
    ]);
    const rows = await withPg((pg) =>
      pg.query(
        "select kind, site_id, author_id from public.ai_usage where organisation_id = $1",
        [org],
      ),
    );
    expect(rows.rows).toEqual([
      { kind: "all", site_id: siteId, author_id: team },
    ]);
  });

  it("the limits apply to the team's writing like any other: the daily limit ends it", async () => {
    // One more allowed (limit 2), then refused with the day's own code.
    const second = await runGeneration(
      deps(admin, createMockClaude([whole()]), minutes(30)),
      request(2),
    );
    expect(second.ok).toBe(true);
    const claude = createMockClaude([]);
    const third = await runGeneration(
      deps(team, claude, minutes(60)),
      request(3),
    );
    // A permitted person is shown the site with the refusal; nothing was called or spent.
    expect(third).toMatchObject({ ok: false, code: "limit_day" });
    expect(claude.calls).toHaveLength(0);
    expect(await usage()).toBe(2);
  });

  it("a stale version is refused before the AI is called, as before", async () => {
    const o = await fixtures.organisation();
    await fixtures.member(o, admin, "admin");
    const p = await fixtures.project(o);
    const sent = await submitClientAnswers(
      { db, organisationId: o, authorId: admin },
      { projectId: p, answers },
    );
    if (!sent.ok) throw new Error("setup");
    const claude = createMockClaude([]);
    const out = await runGeneration(
      {
        actor: { db, organisationId: o, projectId: p, authorId: admin },
        ai: { client: claude },
        now: NOW,
        sleep: noSleep,
      },
      { kind: "all", siteId: sent.siteId, baseVersion: 7 },
    );
    expect(out).toMatchObject({ ok: false, code: "conflict" });
    expect(claude.calls).toHaveLength(0);
  });
});
