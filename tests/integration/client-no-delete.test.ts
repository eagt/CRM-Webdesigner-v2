import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createSite,
  getSite,
  restoreVersion,
  saveSite,
} from "@/crm/site-repository";
import { SiteRepositoryError } from "@/crm/sites";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";

// P5.4: a client can never delete content, enforced by triggers that fire for
// every role including service_role. Real rows, real repository, real
// database; cleaned up by `SiteFixtures`.

const fixtures = new SiteFixtures();
const db = serviceDb();
const studio: Record<string, unknown> = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
);

let org: string;
let project: string;
let admin: string;
let team: string;
let client: string;
let other: string; // a client of another organisation

beforeAll(async () => {
  admin = await fixtures.author();
  team = await fixtures.author();
  client = await fixtures.author();
  other = await fixtures.author();
  org = await fixtures.organisation();
  const org2 = await fixtures.organisation();
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, client, "client");
  await fixtures.member(org2, other, "client");
  project = await fixtures.project(org);
});
afterAll(() => fixtures.cleanup());

type Spec = {
  pages: { id: string; sections: { id: string; content?: unknown }[] }[];
  [key: string]: unknown;
};
const specOf = (site: { current: { spec: unknown } }): Spec =>
  structuredClone(site.current.spec) as Spec;

async function newSite() {
  return createSite(db, {
    organisationId: org,
    projectId: project,
    spec: structuredClone(studio),
    authorId: admin,
    changeSummary: "start",
  });
}

const save = (siteId: string, baseVersion: number, spec: unknown, by: string) =>
  saveSite(db, {
    organisationId: org,
    siteId,
    baseVersion,
    spec,
    authorId: by,
  });

const versionsOf = async (siteId: string) =>
  (await getSite(db, { organisationId: org, siteId })).current.version;

describe("through the repository", () => {
  it("lets a client edit text, add a section and reorder, and refuses removing a section", async () => {
    const site = await newSite();
    // Edit a heading.
    const edited = specOf(site);
    (edited.pages[0].sections[0].content as Record<string, unknown>).heading =
      "A client's heading";
    expect((await save(site.id, 1, edited, client)).version).toBe(2);
    // Reorder two sections of a page.
    const reordered = structuredClone(edited);
    reordered.pages[0].sections.reverse();
    expect((await save(site.id, 2, reordered, client)).version).toBe(3);
    // Remove one: refused, and nothing is written.
    const removed = structuredClone(reordered);
    removed.pages[0].sections.pop();
    const error = await save(site.id, 3, removed, client).catch((e) => e);
    expect(error).toBeInstanceOf(SiteRepositoryError);
    expect((error as SiteRepositoryError).code).toBe("not_allowed");
    expect(await versionsOf(site.id)).toBe(3);
  });

  it("lets an administrator and a team member remove the same section", async () => {
    const site = await newSite();
    const removed = specOf(site);
    removed.pages[0].sections.pop();
    expect((await save(site.id, 1, removed, admin)).version).toBe(2);
    const more = structuredClone(removed);
    more.pages[0].sections.pop();
    expect((await save(site.id, 2, more, team)).version).toBe(3);
  });

  it("refuses a client's restore that would drop content, and allows one that would not", async () => {
    const site = await newSite();
    const smaller = specOf(site);
    smaller.pages[0].sections.pop();
    await save(site.id, 1, smaller, admin); // version 2 has fewer sections
    // Restoring version 1 (more sections) adds content: allowed.
    const up = await restoreVersion(db, {
      organisationId: org,
      siteId: site.id,
      version: 1,
      authorId: client,
    });
    expect(up.version).toBe(3);
    // Restoring version 2 now drops the section again: refused.
    const error = await restoreVersion(db, {
      organisationId: org,
      siteId: site.id,
      version: 2,
      authorId: client,
    }).catch((e) => e);
    expect((error as SiteRepositoryError).code).toBe("not_allowed");
    expect(await versionsOf(site.id)).toBe(3);
  });
});

describe("what the trigger counts, kind by kind (raw rows, no schema in between)", () => {
  const base = () => ({
    schemaVersion: 1,
    pages: [
      { id: "p1", sections: [{ id: "s1" }, { id: "s2" }] },
      { id: "p2", sections: [] },
    ],
    mediaLibrary: [{ id: "m1" }],
    galleries: [{ id: "g1" }],
    blog: { posts: [{ id: "b1" }] },
    forms: [{ id: "f1" }],
    navigation: { header: [{}, {}], footer: [{}] },
  });
  const v = (n: number, spec: Record<string, unknown>) => ({
    ...spec,
    meta: { version: n },
  });

  async function insert(
    siteId: string,
    version: number,
    spec: unknown,
    by: string,
  ) {
    const { error } = await db.from("site_versions").insert({
      organisation_id: org,
      site_id: siteId,
      version,
      spec: spec as never,
      author_id: by,
    });
    return error;
  }

  async function siteWith(spec: unknown): Promise<string> {
    return fixtures.rawSite({
      organisationId: org,
      projectId: project,
      authorId: admin,
      versions: [{ version: 1, spec }],
    });
  }

  const removals: [string, (s: ReturnType<typeof base>) => void][] = [
    ["a page", (s) => void s.pages.pop()],
    ["a section", (s) => void s.pages[0].sections.pop()],
    ["a media item", (s) => void s.mediaLibrary.pop()],
    ["a gallery", (s) => void s.galleries.pop()],
    ["a blog post", (s) => void s.blog.posts.pop()],
    ["a form", (s) => void s.forms.pop()],
    ["a header link", (s) => void s.navigation.header.pop()],
    ["a footer link", (s) => void s.navigation.footer.pop()],
  ];

  it.each(removals)("refuses a client removing %s", async (_, remove) => {
    const siteId = await siteWith(v(1, base()));
    const next = base();
    remove(next);
    expect((await insert(siteId, 2, v(2, next), client))?.code).toBe("23001");
    // The same version by an administrator is fine.
    expect(await insert(siteId, 2, v(2, next), admin)).toBeNull();
  });

  it("allows a client adding, replacing an id with a new one only when nothing is missing, and a first version", async () => {
    const siteId = await siteWith(v(1, base()));
    const more = base();
    more.pages[0].sections.push({ id: "s3" });
    more.navigation.header.push({});
    more.forms.push({ id: "f2" });
    expect(await insert(siteId, 2, v(2, more), client)).toBeNull();
    // Swapping s1 for a new id loses s1: refused.
    const swapped = structuredClone(more);
    swapped.pages[0].sections[0] = { id: "s-new" };
    expect((await insert(siteId, 3, v(3, swapped), client))?.code).toBe(
      "23001",
    );
    // A first version has nothing before it.
    const fresh = await fixtures.rawSite({
      organisationId: org,
      projectId: project,
      authorId: admin,
      versions: [],
    });
    expect(await insert(fresh, 1, v(1, base()), client)).toBeNull();
  });

  it("compares with the version just before, not the first", async () => {
    const siteId = await siteWith(v(1, base()));
    const smaller = base();
    smaller.pages[0].sections.pop();
    expect(await insert(siteId, 2, v(2, smaller), admin)).toBeNull();
    // Equal to version 2: nothing missing against it, though version 1 had s2.
    expect(await insert(siteId, 3, v(3, smaller), client)).toBeNull();
  });

  it("copes with specs that are not shaped like a site", async () => {
    const siteId = await siteWith({
      schemaVersion: 1,
      meta: { version: 1 },
      pages: "nope",
      blog: 3,
    });
    expect(
      await insert(
        siteId,
        2,
        { schemaVersion: 1, meta: { version: 2 } },
        client,
      ),
    ).toBeNull();
  });

  it("only a member of the site's organisation as a client is held to the rule", async () => {
    // A client of ANOTHER organisation is not a member of this one: not held
    // here (no membership, no role), the organisation's own checks apply.
    const siteId = await siteWith(v(1, base()));
    const next = base();
    next.pages.pop();
    expect(await insert(siteId, 2, v(2, next), other)).toBeNull();
  });
});

describe("a client never holds the delete capability", () => {
  async function assigned(user: string) {
    await withPg((pg) =>
      pg.query(
        "insert into public.project_assignments (organisation_id, project_id, user_id) values ($1, $2, $3) on conflict do nothing",
        [org, project, user],
      ),
    );
  }
  const grant = (user: string, capability: string) =>
    db.from("capability_grants").insert({
      organisation_id: org,
      project_id: project,
      user_id: user,
      capability,
    });

  it("is refused for a client, with the server's own key", async () => {
    await assigned(client);
    expect((await grant(client, "delete")).error?.code).toBe("23001");
    expect((await grant(client, "publish")).error).toBeNull();
    // Changing an existing right to delete is refused too.
    const upd = await db
      .from("capability_grants")
      .update({ capability: "delete" })
      .eq("user_id", client);
    expect(upd.error?.code).toBe("23001");
  });

  it("a team member may hold it, but cannot become a client while they do", async () => {
    const person = await fixtures.author();
    await fixtures.member(org, person, "team");
    await assigned(person);
    expect((await grant(person, "delete")).error).toBeNull();
    const toClient = await db
      .from("memberships")
      .update({ role: "client" })
      .eq("user_id", person)
      .eq("organisation_id", org);
    expect(toClient.error?.code).toBe("23001");
    await db.from("capability_grants").delete().eq("user_id", person);
    const ok = await db
      .from("memberships")
      .update({ role: "client" })
      .eq("user_id", person)
      .eq("organisation_id", org);
    expect(ok.error).toBeNull();
  });
});

describe("the helper functions are not callable by people", () => {
  it("are executable by no role but the owner", async () => {
    await withPg(async (pg) => {
      for (const fn of [
        "public.spec_content_keys(jsonb)",
        "public.spec_nav_count(jsonb, text)",
        "public.site_versions_client_no_delete()",
        "public.capability_grants_no_client_delete()",
        "public.memberships_no_client_with_delete()",
      ]) {
        for (const role of ["anon", "authenticated"]) {
          const r = await pg.query(
            "select has_function_privilege($1, $2, 'execute') as ok",
            [role, fn],
          );
          expect(r.rows[0].ok, `${role} ${fn}`).toBe(false);
        }
      }
    });
  });
});
