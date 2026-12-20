import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { archiveCompany, archiveSite } from "@/crm/archive";
import { assignToCompany } from "@/crm/access";
import type { GenerationActor } from "@/crm/generation/actor";
import { mayStartWriting } from "@/crm/generation/permission";
import { manageCompany } from "@/crm/portal/company-management";
import { listViewableCompanies, mayViewCompany } from "@/crm/portal/companies";
import type { Viewer } from "@/crm/portal/viewer";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, getSite, listVersions } from "@/crm/site-repository";
import { listHistoryFor } from "@/crm/version-history";
import type { SiteSpec } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  serviceClient,
  serviceDb,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";

// Edit, delete and restore a company, against the real database: every role
// through its own sign-in (row-level security) and through the server's
// functions (which use the server key and so must decide for themselves).

const fixtures = new SiteFixtures();
const db = serviceDb();
const admin = serviceClient();
const PASSWORD = "company-test-password-1";
const studio: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
);

type Who = "admin" | "assigned" | "unassigned" | "client" | "outsider";
const ids = {} as Record<Who, string>;
const sessions = {} as Record<Who, SupabaseClient>;
let org: string;
let otherOrg: string;
let company: string;
let foreign: string;
let siteA: string;
let siteB: string;

const viewer = (who: Who, role: Viewer["role"]): Viewer => ({
  db,
  organisationId: who === "outsider" ? otherOrg : org,
  userId: ids[who],
  role,
});
const actor = (who: Who): GenerationActor => ({
  db,
  organisationId: who === "outsider" ? otherOrg : org,
  companyId: company,
  authorId: ids[who],
});

async function signIn(email: string): Promise<SupabaseClient> {
  const { apiUrl, publishableKey } = supabaseConfig();
  const client = createClient(apiUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email,
    password: PASSWORD,
  });
  if (error) throw error;
  return client;
}

const nameOf = async (id: string) =>
  (
    await withPg((pg) =>
      pg.query("select name, archived_at from public.companies where id = $1", [
        id,
      ]),
    )
  ).rows[0] as { name: string; archived_at: string | null };

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const key of [
    "admin",
    "assigned",
    "unassigned",
    "client",
    "outsider",
  ] as Who[]) {
    const email = `co-${key}-${run}@example.test`;
    const created = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (created.error) throw created.error;
    ids[key] = created.data.user.id;
    sessions[key] = await signIn(email);
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, ids.admin, "admin");
  await fixtures.member(org, ids.assigned, "team");
  await fixtures.member(org, ids.unassigned, "team");
  await fixtures.member(org, ids.client, "client");
  await fixtures.member(otherOrg, ids.outsider, "admin");
  company = await fixtures.company(org);
  foreign = await fixtures.company(otherOrg);
  await withPg((pg) =>
    pg.query("update public.companies set name = 'Bakery' where id = $1", [
      company,
    ]),
  );
  for (const who of ["assigned", "client"] as const) {
    await assignToCompany(db, {
      organisationId: org,
      companyId: company,
      userId: ids[who],
    });
  }
  for (const name of ["a", "b"]) {
    const site = await createSite(db, {
      organisationId: org,
      companyId: company,
      spec: structuredClone(studio),
      authorId: ids.admin,
      changeSummary: `start ${name}`,
    });
    if (name === "a") siteA = site.id;
    else siteB = site.id;
  }
});

afterAll(async () => {
  await fixtures.cleanup();
  for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id);
});

const idsOf = (rows: { id: string }[] | null) => (rows ?? []).map((r) => r.id);

describe("a live company, read with each person's own session", () => {
  it("is read by the administrator and by those assigned to it, never by an unassigned team member nor across organisations", async () => {
    for (const who of ["admin", "assigned", "client"] as Who[]) {
      expect(
        idsOf((await sessions[who].from("companies").select("id")).data),
        who,
      ).toContain(company);
      expect(
        idsOf((await sessions[who].from("sites").select("id")).data),
        who,
      ).toEqual(expect.arrayContaining([siteA, siteB]));
    }
    expect(
      idsOf((await sessions.unassigned.from("companies").select("id")).data),
    ).not.toContain(company);
    expect(
      idsOf((await sessions.unassigned.from("sites").select("id")).data),
    ).not.toEqual(expect.arrayContaining([siteA]));
    expect(
      idsOf((await sessions.outsider.from("companies").select("id")).data),
    ).toEqual([foreign]);
  });

  it("an unassigned client sees nothing of it", async () => {
    const stranger = `co-stranger-${randomUUID().slice(0, 8)}@example.test`;
    const created = await admin.auth.admin.createUser({
      email: stranger,
      password: PASSWORD,
      email_confirm: true,
    });
    const id = created.data.user!.id;
    try {
      await fixtures.member(org, id, "client");
      const session = await signIn(stranger);
      expect((await session.from("companies").select("id")).data).toEqual([]);
      expect((await session.from("sites").select("id")).data).toEqual([]);
    } finally {
      await withPg((pg) =>
        pg.query("delete from public.memberships where user_id = $1", [id]),
      );
      await admin.auth.admin.deleteUser(id);
    }
  });
});

describe("what a person's own session may write to a company", () => {
  it("only the administrator may make and rename with a browser session; team, client and another organisation may not", async () => {
    const made: string[] = [];
    const r = await sessions.admin
      .from("companies")
      .insert({ organisation_id: org, name: "By admin" })
      .select("id")
      .single();
    expect(r.error).toBeNull();
    made.push(r.data!.id);
    const renamed = await sessions.admin
      .from("companies")
      .update({ name: "Renamed by admin" })
      .eq("id", company)
      .select("id");
    expect(renamed.data).toHaveLength(1);
    for (const who of [
      "assigned",
      "unassigned",
      "client",
      "outsider",
    ] as Who[]) {
      const insert = await sessions[who]
        .from("companies")
        .insert({ organisation_id: org, name: "no" });
      expect(insert.error?.code, who).toBe("42501");
      const rename = await sessions[who]
        .from("companies")
        .update({ name: "Hacked" })
        .eq("id", company)
        .select("id");
      expect(rename.data ?? [], who).toEqual([]);
    }
    await withPg((pg) =>
      pg.query("delete from public.companies where id = any($1::uuid[])", [
        made,
      ]),
    );
    await withPg((pg) =>
      pg.query("update public.companies set name = 'Bakery' where id = $1", [
        company,
      ]),
    );
  });

  it("the database refuses a name over 120 characters, on insert and on rename", async () => {
    const long = "x".repeat(121);
    const insert = await sessions.admin
      .from("companies")
      .insert({ organisation_id: org, name: long });
    expect(insert.error?.code).toBe("23514");
    const rename = await sessions.admin
      .from("companies")
      .update({ name: long })
      .eq("id", company)
      .select("id");
    expect(rename.error?.code).toBe("23514");
    const ok = await sessions.admin
      .from("companies")
      .update({ name: "y".repeat(120) })
      .eq("id", company)
      .select("id");
    expect(ok.error).toBeNull();
    await withPg((pg) =>
      pg.query("update public.companies set name = 'Bakery' where id = $1", [
        company,
      ]),
    );
  });

  it("no session may archive, restore or move a company, nor change what it holds", async () => {
    for (const who of ["admin"] as Who[]) {
      for (const change of [
        { archived_at: new Date().toISOString() },
        { organisation_id: otherOrg },
        { id: randomUUID() },
      ]) {
        const r = await sessions[who]
          .from("companies")
          .update(change)
          .eq("id", company);
        expect(r.error?.code, `${who} ${Object.keys(change)}`).toBe("42501");
      }
      const insert = await sessions[who].from("companies").insert({
        organisation_id: org,
        name: "pre-archived",
        archived_at: new Date().toISOString(),
      });
      expect(insert.error?.code, who).toBe("42501");
    }
    expect((await nameOf(company)).archived_at).toBeNull();
  });
});

describe("the server's company operations", () => {
  const manage = (
    who: Who,
    role: Viewer["role"],
    input: Parameters<typeof manageCompany>[1],
  ) => manageCompany(viewer(who, role), input);

  it("refuse a client, a signed-out caller and a bad company id, and touch nothing", async () => {
    expect(
      (
        await manage("client", "client", {
          operation: "delete",
          companyId: company,
          name: "Bakery",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await manageCompany(null, {
          operation: "delete",
          companyId: company,
          name: "Bakery",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await manage("admin", "admin", {
          operation: "delete",
          companyId: "not-a-uuid",
          name: "Bakery",
        })
      ).ok,
    ).toBe(false);
    expect(await nameOf(company)).toEqual({
      name: "Bakery",
      archived_at: null,
    });
  });

  it("do not let another organisation's administrator see, rename, delete or restore it", async () => {
    for (const operation of ["rename", "delete", "restore"] as const) {
      const r = await manage("outsider", "admin", {
        operation,
        companyId: company,
        name: "Bakery",
        previousName: "Bakery",
      });
      expect(r.ok, operation).toBe(false);
    }
    expect(await nameOf(company)).toEqual({
      name: "Bakery",
      archived_at: null,
    });
  });

  it("create a company in the session's organisation, with a trimmed name", async () => {
    const r = await manage("assigned", "team", {
      operation: "create",
      name: "  Fresh Co  ",
    });
    expect(r).toEqual({ ok: true });
    const rows = (
      await withPg((pg) =>
        pg.query(
          "select id, organisation_id from public.companies where name = 'Fresh Co'",
        ),
      )
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].organisation_id).toBe(org);
    // The creator is assigned to it at once, so they can open what they made.
    const mine = await withPg((pg) =>
      pg.query(
        "select 1 from public.company_assignments where company_id = $1 and user_id = $2",
        [rows[0].id, ids.assigned],
      ),
    );
    expect(mine.rowCount).toBe(1);
    await withPg(async (pg) => {
      await pg.query(
        "delete from public.company_assignments where company_id = $1",
        [rows[0].id],
      );
      await pg.query("delete from public.companies where id = $1", [
        rows[0].id,
      ]);
    });
  });

  it("refuse a team member who is not assigned: nothing is seen or changed", async () => {
    for (const operation of ["rename", "delete", "restore"] as const) {
      const r = await manage("unassigned", "team", {
        operation,
        companyId: company,
        name: operation === "rename" ? "Hijacked" : "Bakery",
        previousName: "Bakery",
      });
      expect(r.ok, operation).toBe(false);
    }
    expect(await nameOf(company)).toEqual({
      name: "Bakery",
      archived_at: null,
    });
    const listed = await listViewableCompanies(viewer("unassigned", "team"));
    expect(listed.ok && listed.companies.map((p) => p.id)).not.toContain(
      company,
    );
    expect(await mayViewCompany(viewer("unassigned", "team"), company)).toBe(
      false,
    );
  });

  it("rename with the stored name and refuse a stale or blank one", async () => {
    const stale = await manage("assigned", "team", {
      operation: "rename",
      companyId: company,
      name: "Bakery 2",
      previousName: "Not the name",
    });
    expect(stale.ok).toBe(false);
    const blank = await manage("assigned", "team", {
      operation: "rename",
      companyId: company,
      name: "   ",
      previousName: "Bakery",
    });
    expect(blank.ok).toBe(false);
    expect(
      await manage("assigned", "team", {
        operation: "rename",
        companyId: company,
        name: "Bakery 2",
        previousName: "Bakery",
      }),
    ).toEqual({ ok: true });
    expect((await nameOf(company)).name).toBe("Bakery 2");
    await manage("admin", "admin", {
      operation: "rename",
      companyId: company,
      name: "Bakery",
      previousName: "Bakery 2",
    });
  });

  it("two renames from the same stale name cannot both win", async () => {
    const results = await Promise.all(
      ["First", "Second"].map((name) =>
        manage("assigned", "team", {
          operation: "rename",
          companyId: company,
          name,
          previousName: "Bakery",
        }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const winner = (await nameOf(company)).name;
    await manage("admin", "admin", {
      operation: "rename",
      companyId: company,
      name: "Bakery",
      previousName: winner,
    });
  });

  it("delete needs the exact, case-sensitive, current name", async () => {
    for (const name of ["bakery", "Bakery ", "Bake", ""]) {
      const r = await manage("assigned", "team", {
        operation: "delete",
        companyId: company,
        name,
      });
      expect(r.ok, JSON.stringify(name)).toBe(false);
    }
    expect((await nameOf(company)).archived_at).toBeNull();
  });

  it("a delete racing a rename never archives a company under a different name", async () => {
    const [rename, del] = await Promise.all([
      manage("assigned", "team", {
        operation: "rename",
        companyId: company,
        name: "Renamed in the race",
        previousName: "Bakery",
      }),
      manage("assigned", "team", {
        operation: "delete",
        companyId: company,
        name: "Bakery",
      }),
    ]);
    const row = await nameOf(company);
    // Either the delete saw the old name (then the rename finds it archived and
    // is refused) or the rename came first (then the delete sees a new name).
    expect(rename.ok && del.ok).toBe(false);
    if (del.ok) expect(row.name).toBe("Bakery");
    if (rename.ok) expect(row.archived_at).toBeNull();
    await withPg((pg) =>
      pg.query(
        "update public.companies set name = 'Bakery', archived_at = null where id = $1",
        [company],
      ),
    );
  });
});

describe("deleting and restoring a company", () => {
  it("hides it from lists and every route, keeps its data, and restores it intact", async () => {
    // One site is archived on its own before the company is.
    await archiveSite(db, { organisationId: org, siteId: siteB });
    const versionsBefore = await listVersions(db, {
      organisationId: org,
      siteId: siteA,
    });

    const deleted = await manageCompany(viewer("assigned", "team"), {
      operation: "delete",
      companyId: company,
      name: "Bakery",
    });
    expect(deleted).toEqual({ ok: true });
    expect((await nameOf(company)).archived_at).not.toBeNull();

    // Lists and direct routes.
    for (const [who, role] of [
      ["admin", "admin"],
      ["unassigned", "team"],
      ["assigned", "team"],
      ["client", "client"],
    ] as const) {
      const listed = await listViewableCompanies(viewer(who, role));
      expect(listed.ok && listed.companies.map((p) => p.id), who).not.toContain(
        company,
      );
      expect(await mayViewCompany(viewer(who, role), company), who).toBe(false);
    }
    // Writing: AI, saving, history and export of any of its sites are refused.
    expect(
      await mayStartWriting(db, {
        organisationId: org,
        companyId: company,
        userId: ids.assigned,
      }),
    ).toBe(false);
    const current = await getSite(db, { organisationId: org, siteId: siteA });
    const save = await saveVersionFor(actor("assigned"), {
      siteId: siteA,
      baseVersion: current.current.version,
      summary: "after delete",
      spec: structuredClone(studio) as SiteSpec,
    });
    expect(save.ok).toBe(false);
    expect(
      (await listHistoryFor(actor("assigned"), { siteId: siteA })).ok,
    ).toBe(false);
    // The database itself refuses a version for an archived company.
    await expect(
      withPg((pg) =>
        pg.query(
          `insert into public.site_versions (organisation_id, site_id, version, spec, author_id)
           values ($1, $2, $3, '{}'::jsonb, $4)`,
          [org, siteA, current.current.version + 1, ids.admin],
        ),
      ),
    ).rejects.toMatchObject({ code: "55000" });

    // With their own sessions: the unassigned team member and the other
    // organisation still see nothing of it.
    for (const who of ["unassigned", "outsider"] as Who[]) {
      expect(
        idsOf((await sessions[who].from("companies").select("id")).data),
        who,
      ).not.toContain(company);
      expect(
        idsOf((await sessions[who].from("sites").select("id")).data),
        who,
      ).not.toContain(siteA);
    }
    // A second delete of a deleted company finds nothing to delete.
    expect(
      (
        await manageCompany(viewer("admin", "admin"), {
          operation: "delete",
          companyId: company,
          name: "Bakery",
        })
      ).ok,
    ).toBe(false);

    // Restoring: refused to a client, an unassigned team member and another organisation.
    for (const v of [
      viewer("client", "client"),
      viewer("unassigned", "team"),
      viewer("outsider", "admin"),
    ]) {
      expect(
        (await manageCompany(v, { operation: "restore", companyId: company }))
          .ok,
      ).toBe(false);
    }
    expect((await nameOf(company)).archived_at).not.toBeNull();

    // The administrator and an assigned team member restore at once: one wins.
    const restores = await Promise.all([
      manageCompany(viewer("assigned", "team"), {
        operation: "restore",
        companyId: company,
      }),
      manageCompany(viewer("admin", "admin"), {
        operation: "restore",
        companyId: company,
      }),
    ]);
    expect(restores.filter((r) => r.ok)).toHaveLength(1);
    expect(await nameOf(company)).toEqual({
      name: "Bakery",
      archived_at: null,
    });

    // Everything is back, and the independent site archive survived.
    expect(await mayViewCompany(viewer("client", "client"), company)).toBe(
      true,
    );
    expect(
      await listVersions(db, { organisationId: org, siteId: siteA }),
    ).toEqual(versionsBefore);
    const sites = (
      await withPg((pg) =>
        pg.query(
          "select id, archived_at from public.sites where company_id = $1",
          [company],
        ),
      )
    ).rows as { id: string; archived_at: string | null }[];
    expect(sites.find((s) => s.id === siteA)?.archived_at).toBeNull();
    expect(sites.find((s) => s.id === siteB)?.archived_at).not.toBeNull();
    // Assignments survived too.
    expect(
      (
        await withPg((pg) =>
          pg.query(
            "select count(*)::int as n from public.company_assignments where company_id = $1",
            [company],
          ),
        )
      ).rows[0].n,
    ).toBe(2);
  });

  it("archiving directly with the archive helper leaves the same state the server action does", async () => {
    await archiveCompany(db, { organisationId: org, companyId: company });
    expect(
      (
        await manageCompany(viewer("admin", "admin"), {
          operation: "restore",
          companyId: company,
        })
      ).ok,
    ).toBe(true);
  });
});
