import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  archiveCompany,
  archiveSite,
  ArchiveError,
  listCompanies,
  listSites,
  unarchiveCompany,
  unarchiveSite,
} from "@/crm/archive";
import { findDefaultCompany } from "@/crm/auth/membership";
import { createSite, getSite, saveSite } from "@/crm/site-repository";
import { SiteRepositoryError } from "@/crm/sites";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  serviceClient,
  serviceDb,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";

// P5.4a: archive instead of delete, and the two owner-only erasure functions,
// against the real local database. Committed rows, removed by `SiteFixtures`
// (and the "erased person" placeholder, removed at the end so the other files
// still see an Auth with no users).

const studio: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
);

const fixtures = new SiteFixtures();
const db = serviceDb();
const PLACEHOLDER = "00000000-0000-4000-8000-0000000000e0";

let org: string;
let org2: string;
let admin: string;
let writer: string;

const spec = (version: number, updatedBy: string) => ({
  schemaVersion: 1,
  meta: { version, updatedBy },
});

beforeAll(async () => {
  admin = await fixtures.author();
  writer = await fixtures.author();
  org = await fixtures.organisation();
  org2 = await fixtures.organisation();
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, writer, "team");
});
afterAll(async () => {
  await fixtures.cleanup();
  await withPg((pg) =>
    pg.query("delete from auth.users where id = $1", [PLACEHOLDER]),
  );
});

async function site(companyId: string, by = admin) {
  return fixtures.rawSite({
    organisationId: org,
    companyId,
    authorId: by,
    versions: [{ version: 1, spec: spec(1, by) }],
  });
}

/** A raw insert of the next version, as the server would write it. */
async function insertVersion(siteId: string, version: number) {
  const { error } = await db.from("site_versions").insert({
    organisation_id: org,
    site_id: siteId,
    version,
    spec: spec(version, admin),
    author_id: admin,
  });
  return error;
}

describe("archive", () => {
  it("hides a site from the lists, keeps it readable by id, and takes no new version until it is un-archived", async () => {
    const company = await fixtures.company(org);
    const live = await site(company);
    const old = await site(company);
    expect(
      (await listSites(db, { organisationId: org, companyId: company }))
        .map((s) => s.id)
        .sort(),
    ).toEqual([live, old].sort());

    await archiveSite(db, { organisationId: org, siteId: old });
    const shown = await listSites(db, {
      organisationId: org,
      companyId: company,
    });
    expect(shown.map((s) => s.id)).toEqual([live]);
    const all = await listSites(db, {
      organisationId: org,
      companyId: company,
      includeArchived: true,
    });
    expect(all.map((s) => s.id).sort()).toEqual([live, old].sort());
    expect(all.find((s) => s.id === old)?.archivedAt).not.toBeNull();

    // History untouched and readable by id (an archived site can still be exported).
    const rows = await db
      .from("site_versions")
      .select("version")
      .eq("site_id", old);
    expect(rows.data).toHaveLength(1);
    expect((await insertVersion(old, 2))?.code).toBe("55000");
    expect(await insertVersion(live, 2)).toBeNull();

    await unarchiveSite(db, { organisationId: org, siteId: old });
    expect(await insertVersion(old, 2)).toBeNull();
    expect(
      (await listSites(db, { organisationId: org, companyId: company }))
        .map((s) => s.id)
        .sort(),
    ).toEqual([live, old].sort());
  });

  it("an archived company hides its sites and takes no version either", async () => {
    const company = await fixtures.company(org);
    const s = await site(company);
    await archiveCompany(db, { organisationId: org, companyId: company });
    expect(
      (await listCompanies(db, { organisationId: org })).map((p) => p.id),
    ).not.toContain(company);
    expect(
      (
        await listCompanies(db, { organisationId: org, includeArchived: true })
      ).map((p) => p.id),
    ).toContain(company);
    expect(
      (await listSites(db, { organisationId: org })).map((x) => x.id),
    ).not.toContain(s);
    expect(
      (await listSites(db, { organisationId: org, includeArchived: true })).map(
        (x) => x.id,
      ),
    ).toContain(s);
    expect((await insertVersion(s, 2))?.code).toBe("55000");
    await unarchiveCompany(db, { organisationId: org, companyId: company });
    expect(await insertVersion(s, 2)).toBeNull();
  });

  it("the repository reports a save to an archived site as `archived`, and reads it by id", async () => {
    const company = await fixtures.company(org);
    const created = await createSite(db, {
      organisationId: org,
      companyId: company,
      spec: structuredClone(studio),
      authorId: admin,
    });
    await archiveSite(db, { organisationId: org, siteId: created.id });
    const error = await saveSite(db, {
      organisationId: org,
      siteId: created.id,
      baseVersion: 1,
      spec: structuredClone(created.current.spec),
      authorId: admin,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(SiteRepositoryError);
    expect((error as SiteRepositoryError).code).toBe("archived");
    // Found by id although archived: an archived site can still be exported.
    const read = await getSite(db, { organisationId: org, siteId: created.id });
    expect(read.current.version).toBe(1);
    await unarchiveSite(db, { organisationId: org, siteId: created.id });
    const saved = await saveSite(db, {
      organisationId: org,
      siteId: created.id,
      baseVersion: 1,
      spec: structuredClone(created.current.spec),
      authorId: admin,
    });
    expect(saved.version).toBe(2);
  });

  it("archiving twice keeps the first time, and another organisation's id is not found", async () => {
    const company = await fixtures.company(org);
    await archiveCompany(db, { organisationId: org, companyId: company });
    const first = (
      await listCompanies(db, { organisationId: org, includeArchived: true })
    ).find((p) => p.id === company)!.archivedAt;
    await new Promise((r) => setTimeout(r, 15));
    await archiveCompany(db, { organisationId: org, companyId: company });
    const second = (
      await listCompanies(db, { organisationId: org, includeArchived: true })
    ).find((p) => p.id === company)!.archivedAt;
    expect(second).toBe(first);
    await expect(
      archiveCompany(db, { organisationId: org2, companyId: company }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      archiveSite(db, { organisationId: org, siteId: "nope" }),
    ).rejects.toBeInstanceOf(ArchiveError);
  });

  it("is skipped when choosing the company for new sites", async () => {
    const orgX = await fixtures.organisation();
    const first = await fixtures.company(orgX);
    await new Promise((r) => setTimeout(r, 15));
    const second = await fixtures.company(orgX);
    expect(await findDefaultCompany(db, orgX)).toBe(first);
    await archiveCompany(db, { organisationId: orgX, companyId: first });
    expect(await findDefaultCompany(db, orgX)).toBe(second);
    await archiveCompany(db, { organisationId: orgX, companyId: second });
    expect(await findDefaultCompany(db, orgX)).toBeNull();
  });

  it("a person's own session cannot archive anything, but still reads an archived site", async () => {
    const company = await fixtures.company(org);
    const s = await site(company);
    await archiveSite(db, { organisationId: org, siteId: s });
    const admin2 = serviceClient();
    const email = `p54a-${randomUUID().slice(0, 8)}@example.test`;
    const created = await admin2.auth.admin.createUser({
      email,
      password: "archive-test-password-1",
      email_confirm: true,
    });
    const id = created.data.user!.id;
    try {
      await fixtures.member(org, id, "admin");
      const { apiUrl, publishableKey } = supabaseConfig();
      const user = createClient(apiUrl, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await user.auth.signInWithPassword({
        email,
        password: "archive-test-password-1",
      });
      // Still readable (the export keeps working).
      expect(
        (await user.from("sites").select("id").eq("id", s)).data,
      ).toHaveLength(1);
      expect(
        (await user.from("site_versions").select("version").eq("site_id", s))
          .data,
      ).toHaveLength(1);
      // No privilege to change the column, on either table.
      for (const table of ["sites", "companies"]) {
        const r = await user
          .from(table)
          .update({ archived_at: null })
          .eq("id", table === "sites" ? s : company);
        expect(r.error?.code, table).toBe("42501");
      }
    } finally {
      await withPg((pg) =>
        pg.query("delete from public.memberships where user_id = $1", [id]),
      );
      await admin2.auth.admin.deleteUser(id);
    }
  });
});

describe("erasure", () => {
  const owner = <T>(text: string, params: unknown[] = []) =>
    withPg((pg) => pg.query<T extends object ? T : never>(text, params));

  it("the functions can be run by the database owner only", async () => {
    await withPg(async (pg) => {
      for (const fn of [
        "public.erased_person_id()",
        "public.erase_person(uuid)",
        "public.erase_company(uuid)",
      ]) {
        for (const role of ["anon", "authenticated", "service_role"]) {
          const r = await pg.query(
            "select has_function_privilege($1, $2, 'execute') as ok",
            [role, fn],
          );
          expect(r.rows[0].ok, `${role} ${fn}`).toBe(false);
        }
      }
    });
    // Over the API, with the server's own key: refused.
    const r = await serviceClient().rpc("erase_person", {
      person: randomUUID(),
    });
    expect(r.error).not.toBeNull();
  });

  it("erase_person moves what a person authored to the placeholder, removes their access and account, and keeps the history", async () => {
    const person = await fixtures.author();
    await fixtures.member(org, person, "team");
    const company = await fixtures.company(org);
    const s = await site(company);
    // Version 2 is by the person (the fixture helper gives every version one author).
    await db.from("site_versions").insert({
      organisation_id: org,
      site_id: s,
      version: 2,
      spec: spec(2, person) as never,
      author_id: person,
    });
    // A version by someone else that carries this person's id in its stamp (a restore).
    await db.from("site_versions").insert({
      organisation_id: org,
      site_id: s,
      version: 3,
      spec: spec(3, person) as never,
      author_id: admin,
    });
    // Their authored AI usage, assignment, grants, and what they granted.
    await owner(
      `insert into public.ai_usage (organisation_id, company_id, site_id, author_id, kind, reserved_tokens)
       values ($1, $2, $3, $4, 'all', 5)`,
      [org, company, s, person],
    );
    await owner(
      `insert into public.company_assignments (organisation_id, company_id, user_id, assigned_by)
       values ($1, $2, $3, $4), ($1, $2, $5, $4)`,
      [org, company, person, admin, writer],
    );
    await owner(
      `insert into public.capability_grants (organisation_id, company_id, user_id, capability, granted_by)
       values ($1, $2, $3, 'publish', $4), ($1, $2, $5, 'restore', $4)`,
      [org, company, person, admin, writer],
    );
    // The person assigned the other team member: that "assigned by" must go.
    await owner(
      "update public.company_assignments set assigned_by = $1 where user_id = $2 and company_id = $3",
      [person, writer, company],
    );

    const result = await owner<{ r: Record<string, number> }>(
      "select public.erase_person($1) as r",
      [person],
    );
    expect(result.rows[0].r).toMatchObject({
      versions: 1,
      stamps: 1,
      ai_usage: 1,
    });

    const versions = await owner<{
      version: number;
      author_id: string;
      by: string;
    }>(
      "select version, author_id, spec #>> '{meta,updatedBy}' as by from public.site_versions where site_id = $1 order by version",
      [s],
    );
    expect(versions.rows).toEqual([
      { version: 1, author_id: admin, by: admin },
      { version: 2, author_id: PLACEHOLDER, by: PLACEHOLDER },
      { version: 3, author_id: admin, by: PLACEHOLDER },
    ]);
    const left = await owner<{ n: number }>(
      `select (select count(*) from auth.users where id = $1)::int
            + (select count(*) from public.memberships where user_id = $1)::int
            + (select count(*) from public.company_assignments where user_id = $1)::int
            + (select count(*) from public.capability_grants where user_id = $1)::int
            + (select count(*) from public.ai_usage where author_id = $1)::int
            + (select count(*) from public.company_assignments where assigned_by = $1)::int as n`,
      [person],
    );
    expect(left.rows[0].n).toBe(0);
    // The other member's own rows stay.
    const kept = await owner<{ n: number }>(
      "select count(*)::int as n from public.company_assignments where user_id = $1",
      [writer],
    );
    expect(kept.rows[0].n).toBe(1);
    // The placeholder is an Auth user nobody can sign in as.
    const ph = await owner<{
      email: string | null;
      encrypted_password: string | null;
    }>("select email, encrypted_password from auth.users where id = $1", [
      PLACEHOLDER,
    ]);
    expect(ph.rows).toEqual([{ email: null, encrypted_password: null }]);
  });

  it("history is immutable again afterwards, and a repeat run is harmless", async () => {
    const person = await fixtures.author();
    await fixtures.member(org, person, "team");
    await owner("select public.erase_person($1)", [person]);
    const triggers = await owner<{ tgname: string; tgenabled: string }>(
      `select tgname, tgenabled from pg_trigger
       where tgname in ('site_versions_immutable_row', 'ai_usage_guard_update')`,
    );
    expect(triggers.rows.map((t) => t.tgenabled)).toEqual(["O", "O"]);
    await expect(
      owner("select public.erase_person($1)", [person]),
    ).rejects.toThrow(/no such person/);
    await expect(
      owner("update public.site_versions set change_summary = 'x'"),
    ).rejects.toThrow(/immutable/);
  });

  it("erase_person refuses the only administrator, and changes nothing", async () => {
    const solo = await fixtures.organisation();
    const only = await fixtures.author();
    await fixtures.member(solo, only, "admin");
    await expect(
      owner("select public.erase_person($1)", [only]),
    ).rejects.toThrow(/only administrator/);
    const still = await owner<{ n: number }>(
      "select count(*)::int as n from auth.users where id = $1",
      [only],
    );
    expect(still.rows[0].n).toBe(1);
    // With a second administrator it goes through.
    const second = await fixtures.author();
    await fixtures.member(solo, second, "admin");
    await owner("select public.erase_person($1)", [only]);
  });

  it("erase_person refuses the placeholder and nothing", async () => {
    await expect(owner("select public.erase_person(null)")).rejects.toThrow(
      /not a person/,
    );
    await expect(
      owner("select public.erase_person($1)", [PLACEHOLDER]),
    ).rejects.toThrow(/not a person/);
  });

  it("erase_company deletes the company and all under it, and nothing else", async () => {
    const doomed = await fixtures.company(org);
    const spared = await fixtures.company(org);
    const a = await fixtures.rawSite({
      organisationId: org,
      companyId: doomed,
      authorId: admin,
      versions: [
        { version: 1, spec: spec(1, admin) },
        { version: 2, spec: spec(2, admin) },
      ],
    });
    const b = await site(spared);
    await owner(
      `insert into public.ai_usage (organisation_id, company_id, site_id, author_id, kind, reserved_tokens)
       values ($1, $2, $3, $4, 'all', 5)`,
      [org, doomed, a, admin],
    );
    await owner(
      "insert into public.company_assignments (organisation_id, company_id, user_id) values ($1, $2, $3)",
      [org, doomed, writer],
    );
    await owner(
      "insert into public.section_grants (organisation_id, company_id, site_id, user_id, section_id) values ($1, $2, $3, $4, 's1')",
      [org, doomed, a, writer],
    );
    const result = await owner<{ r: Record<string, number> }>(
      "select public.erase_company($1) as r",
      [doomed],
    );
    expect(result.rows[0].r).toEqual({ ai_usage: 1, versions: 2, sites: 1 });
    const gone = await owner<{ n: number }>(
      `select (select count(*) from public.companies where id = $1)::int
            + (select count(*) from public.sites where id = $2)::int
            + (select count(*) from public.site_versions where site_id = $2)::int
            + (select count(*) from public.company_assignments where company_id = $1)::int
            + (select count(*) from public.section_grants where company_id = $1)::int as n`,
      [doomed, a],
    );
    expect(gone.rows[0].n).toBe(0);
    const kept = await owner<{ n: number }>(
      "select count(*)::int as n from public.site_versions where site_id = $1",
      [b],
    );
    expect(kept.rows[0].n).toBe(1);
    // Immutable again, and no such company the second time.
    await expect(
      owner("update public.site_versions set change_summary = 'x'"),
    ).rejects.toThrow(/immutable/);
    await expect(
      owner("select public.erase_company($1)", [doomed]),
    ).rejects.toThrow(/no such company/);
  });
});
