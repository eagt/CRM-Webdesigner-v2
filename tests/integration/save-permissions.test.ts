import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assignToCompany,
  setCapabilities,
  setSectionGrants,
} from "@/crm/access";
import type { GenerationActor } from "@/crm/generation/actor";
import { createSite, getSite } from "@/crm/site-repository";
import { saveVersionFor } from "@/crm/save-version";
import {
  compareVersionFor,
  listHistoryFor,
  restoreVersionFor,
} from "@/crm/version-history";
import type { SiteSpec } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";

// P5.5: the server saves and restores only what the person may change, with
// real memberships, assignments, capabilities and section grants in the real
// database. The rules themselves are tested without a database in
// `tests/crm/save-permission.test.ts`; this proves they are applied, for every
// role, to what is sent, and that a refused save writes nothing.

const fixtures = new SiteFixtures();
const db = serviceDb();
const studio: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
);

let org: string;
let otherOrg: string;
let company: string;
let siteId: string;
const people = {} as Record<
  "admin" | "team" | "limited" | "stranger" | "client" | "outsider",
  string
>;

const actor = (who: keyof typeof people): GenerationActor => ({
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
    "stranger",
    "client",
    "outsider",
  ] as const) {
    people[key] = await fixtures.author();
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, people.admin, "admin");
  await fixtures.member(org, people.team, "team");
  await fixtures.member(org, people.limited, "team");
  await fixtures.member(org, people.stranger, "team");
  await fixtures.member(org, people.client, "client");
  await fixtures.member(otherOrg, people.outsider, "admin");
  company = await fixtures.company(org);
  const base = { organisationId: org, companyId: company };
  for (const who of ["team", "limited", "client"] as const) {
    await assignToCompany(db, { ...base, userId: people[who] });
  }
  const created = await createSite(db, {
    ...base,
    spec: structuredClone(studio),
    authorId: people.admin,
    changeSummary: "start",
  });
  siteId = created.id;
  // `team` may reorder and restore; `limited` has one section and nothing else.
  await setCapabilities(db, {
    ...base,
    userId: people.team,
    capabilities: ["add_reorder", "restore"],
  });
});
afterAll(() => fixtures.cleanup());

const current = async () =>
  (await getSite(db, { organisationId: org, siteId })).current;

/** A copy of the current spec, changed by `edit`, sent as `who`. */
async function send(
  who: keyof typeof people,
  edit: (spec: SiteSpec) => void,
  summary = "A change",
) {
  const now = await current();
  const spec = structuredClone(now.spec);
  edit(spec);
  return saveVersionFor(actor(who), {
    siteId,
    baseVersion: now.version,
    summary,
    spec,
  });
}

const heading = (spec: SiteSpec, page = 0, index = 0, text = "Edited") => {
  (
    spec.pages[page].sections[index].content as Record<string, unknown>
  ).heading = text;
};

describe("saving", () => {
  it("lets an administrator change anything", async () => {
    const out = await send("admin", (s) => {
      heading(s);
      s.design.template = "admin-template";
    });
    expect(out).toMatchObject({ ok: true });
  });

  it("lets a team member edit content", async () => {
    expect(
      await send("team", (s) => heading(s, 1, 0, "By the team")),
    ).toMatchObject({ ok: true });
  });

  it("refuses what the team member was not given, saying which rule, and writes nothing", async () => {
    const before = (await current()).version;
    const design = await send("team", (s) => void (s.design.template = "nope"));
    expect(design).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["design"],
    });
    const remove = await send("team", (s) => void s.pages[0].sections.pop());
    expect(remove).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["delete"],
    });
    const publish = await send(
      "team",
      (s) =>
        void (s.meta.status =
          s.meta.status === "published" ? "draft" : "published"),
    );
    expect(publish).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["publish"],
    });
    expect((await current()).version).toBe(before);
  });

  it("allows what the capability covers: reordering with add_reorder", async () => {
    const out = await send("team", (s) => void s.pages[0].sections.reverse());
    expect(out).toMatchObject({ ok: true });
  });

  it("holds a limited team member to the sections listed", async () => {
    const now = await current();
    const mine = now.spec.pages[1].sections[0].id;
    await setSectionGrants(db, {
      organisationId: org,
      companyId: company,
      siteId,
      userId: people.limited,
      sectionIds: [mine],
    });
    expect(
      await send("limited", (s) => heading(s, 1, 0, "Mine")),
    ).toMatchObject({ ok: true });
    const other = await send("limited", (s) => heading(s, 1, 1, "Not mine"));
    expect(other).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["section"],
    });
    const wide = await send(
      "limited",
      (s) => void (s.pages[0].title = "Site-wide"),
    );
    expect(wide).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["site_wide"],
    });
  });

  it("refuses a client, a team member who is not on the company, and a person of another organisation", async () => {
    const client = await send(
      "client",
      (s) => void (s.pages[0].title = "By a client"),
    );
    expect(client).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["client"],
    });
    const stranger = await send(
      "stranger",
      (s) => void (s.pages[0].title = "By a stranger"),
    );
    expect(stranger).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["unassigned"],
    });
    // The outsider's organisation does not have this site: nothing is found, nothing written.
    const now = await current();
    const out = await saveVersionFor(actor("outsider"), {
      siteId,
      baseVersion: now.version,
      summary: "x",
      spec: now.spec,
    });
    expect(out.ok).toBe(false);
    expect((await current()).version).toBe(now.version);
  });

  it("checks against the stored version, not against what the sender says the base was", async () => {
    // The sender claims an older base but the diff is taken from the stored
    // current one: a deleted section cannot be smuggled in as 'already gone'.
    const now = await current();
    const spec = structuredClone(now.spec);
    spec.pages[0].sections.pop();
    const out = await saveVersionFor(actor("team"), {
      siteId,
      baseVersion: now.version - 1,
      summary: "x",
      spec,
    });
    expect(out).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["delete"],
    });
  });

  it("a blog post (P8.5a): a team member may add and edit one, but only someone with delete may remove it, never a client", async () => {
    const added = await send("team", (s) =>
      s.blog.posts.push({
        id: "post_hello",
        slug: "hello",
        title: "Hello",
        date: "2026-12-04",
        author: "Studio North",
        tags: [],
        excerpt: "",
        body: "",
        status: "draft",
      }),
    );
    expect(added).toMatchObject({ ok: true });
    const edited = await send("team", (s) => {
      s.blog.posts[0].body = "## Hello\n\nThe first post.";
      s.blog.posts[0].status = "published";
    });
    expect(edited).toMatchObject({ ok: true });

    const before = (await current()).version;
    const gone = (s: SiteSpec) => void (s.blog.posts = []);
    expect(await send("team", gone)).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["delete"],
    });
    expect(await send("client", gone)).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["client"],
    });
    expect((await current()).version).toBe(before);
    expect((await current()).spec.blog.posts).toHaveLength(1);
    // With delete, the same removal is saved.
    expect(await send("admin", gone)).toMatchObject({ ok: true });
  });

  it("an invalid spec from a team member is `invalid`, not a permission answer", async () => {
    const now = await current();
    const out = await saveVersionFor(actor("team"), {
      siteId,
      baseVersion: now.version,
      summary: "x",
      spec: { nonsense: true },
    });
    expect(out).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("the status lifecycle (P11.7)", () => {
  it("a team member without publish may send a site for review and take it back to draft", async () => {
    expect(
      await send("team", (s) => void (s.meta.status = "draft")),
    ).toMatchObject({ ok: true });
    expect((await current()).spec.meta.status).toBe("draft");
    expect(
      await send("team", (s) => void (s.meta.status = "in_review")),
    ).toMatchObject({ ok: true });
    expect((await current()).spec.meta.status).toBe("in_review");
  });

  it("publishing is refused to the team member, and allowed to an administrator", async () => {
    const before = (await current()).version;
    expect(
      await send("team", (s) => void (s.meta.status = "published")),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["publish"] });
    expect((await current()).version).toBe(before);
    expect(
      await send("admin", (s) => void (s.meta.status = "published")),
    ).toMatchObject({ ok: true });
  });

  it("a live site cannot go straight back to in review, even for an administrator, and nothing is written", async () => {
    const before = (await current()).version;
    expect(
      await send("admin", (s) => void (s.meta.status = "in_review")),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["status"] });
    expect((await current()).version).toBe(before);
    expect(
      await send("admin", (s) => void (s.meta.status = "draft")),
    ).toMatchObject({ ok: true });
  });

  it("a restore keeps the status the site has now, so it can neither publish nor unpublish", async () => {
    expect(
      await send("admin", (s) => void (s.meta.status = "published")),
    ).toMatchObject({ ok: true });
    // Version 1 is in review; the team member may restore but not publish.
    const out = await restoreVersionFor(actor("team"), {
      siteId,
      version: 1,
      baseVersion: (await current()).version,
    });
    expect(out).toMatchObject({ ok: true });
    expect((await current()).spec.meta.status).toBe("published");
    expect(
      await send("admin", (s) => void (s.meta.status = "draft")),
    ).toMatchObject({ ok: true });
  });

  it("a client cannot change the status", async () => {
    expect(
      await send("client", (s) => void (s.meta.status = "published")),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["client"] });
  });
});

describe("history and restore", () => {
  it("restore is its own right: refused without it, allowed with it", async () => {
    const request = { siteId, version: 1 };
    const now = await current();
    const withoutRight = await restoreVersionFor(actor("limited"), {
      ...request,
      baseVersion: now.version,
    });
    expect(withoutRight).toEqual({ ok: false, reason: "not-allowed" });
    for (const who of ["client", "stranger"] as const) {
      expect(
        await restoreVersionFor(actor(who), {
          ...request,
          baseVersion: now.version,
        }),
      ).toEqual({
        ok: false,
        reason: "not-allowed",
      });
    }
    const allowed = await restoreVersionFor(actor("team"), {
      ...request,
      baseVersion: now.version,
    });
    expect(allowed).toMatchObject({ ok: true });
    const admin = await restoreVersionFor(actor("admin"), {
      ...request,
      baseVersion: (await current()).version,
    });
    expect(admin).toMatchObject({ ok: true });
  });

  it("only people on the company see its history", async () => {
    for (const who of ["admin", "team", "limited", "client"] as const) {
      expect(await listHistoryFor(actor(who), { siteId }), who).toMatchObject({
        ok: true,
      });
      expect(
        await compareVersionFor(actor(who), { siteId, version: 2 }),
        who,
      ).toMatchObject({ ok: true });
    }
    expect(await listHistoryFor(actor("stranger"), { siteId })).toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect(
      await compareVersionFor(actor("stranger"), { siteId, version: 2 }),
    ).toEqual({
      ok: false,
      reason: "not-allowed",
    });
  });
});
