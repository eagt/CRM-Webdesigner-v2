import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AccessError,
  assignToCompany,
  getCompanyAccess,
  listAssignedCompanies,
  removeFromCompany,
  setCapabilities,
  setSectionGrants,
} from "@/crm/access";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";
import { failure, inRolledBackTx } from "../helpers/transaction";

// P5.2: the access tables, their constraints and grants, and the repository
// writes on top of them, against the real local database. Rows are committed
// (the repository goes over HTTP) and removed by `SiteFixtures`.

const fixtures = new SiteFixtures();
const db = serviceDb();

let orgA: string;
let orgB: string;
let companyA1: string;
let companyA2: string;
let companyB: string;
let siteA1: string;
let siteA2: string;
let admin: string;
let team: string;
let client: string;
let outsider: string;

const spec1 = { schemaVersion: 1, meta: { version: 1 } };

beforeAll(async () => {
  admin = await fixtures.author();
  team = await fixtures.author();
  client = await fixtures.author();
  outsider = await fixtures.author();
  orgA = await fixtures.organisation();
  orgB = await fixtures.organisation();
  await fixtures.member(orgA, admin, "admin");
  await fixtures.member(orgA, team, "team");
  await fixtures.member(orgA, client, "client");
  await fixtures.member(orgB, outsider, "team");
  companyA1 = await fixtures.company(orgA);
  companyA2 = await fixtures.company(orgA);
  companyB = await fixtures.company(orgB);
  const site = (organisationId: string, companyId: string) =>
    fixtures.rawSite({
      organisationId,
      companyId,
      authorId: admin,
      versions: [{ version: 1, spec: spec1 }],
    });
  siteA1 = await site(orgA, companyA1);
  siteA2 = await site(orgA, companyA2);
});
afterAll(() => fixtures.cleanup());

const TABLES = ["company_assignments", "capability_grants", "section_grants"];

describe("the tables and their grants", () => {
  it("have row level security on and only the admin policies of P5.3", async () => {
    await withPg(async (pg) => {
      const rls = await pg.query(
        `select relname, relrowsecurity from pg_class
         where relnamespace = 'public'::regnamespace and relname = any($1)`,
        [TABLES],
      );
      expect(rls.rows).toHaveLength(3);
      expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);
      // select for the person and the admin; insert and delete for the admin.
      const policies = await pg.query(
        "select tablename, cmd from pg_policies where schemaname = 'public' and tablename = any($1) order by 1, 2",
        [TABLES],
      );
      expect(policies.rows.map((r) => `${r.tablename} ${r.cmd}`)).toEqual([
        "capability_grants DELETE",
        "capability_grants INSERT",
        "capability_grants SELECT",
        "company_assignments DELETE",
        "company_assignments INSERT",
        "company_assignments SELECT",
        "section_grants DELETE",
        "section_grants INSERT",
        "section_grants SELECT",
      ]);
    });
  });

  it("give anon nothing, authenticated select, insert and delete (no update), service_role everything", async () => {
    await withPg(async (pg) => {
      const expected: Record<string, Record<string, boolean>> = {
        anon: { select: false, insert: false, update: false, delete: false },
        authenticated: {
          select: true,
          insert: true,
          update: false,
          delete: true,
        },
        service_role: {
          select: true,
          insert: true,
          update: true,
          delete: true,
        },
      };
      for (const table of TABLES) {
        for (const [role, privileges] of Object.entries(expected)) {
          for (const [privilege, want] of Object.entries(privileges)) {
            const r = await pg.query(
              "select has_table_privilege($1, $2, $3) as ok",
              [role, `public.${table}`, privilege],
            );
            expect(r.rows[0].ok, `${role} ${privilege} ${table}`).toBe(want);
          }
        }
      }
    });
  });
});

describe("constraints", () => {
  const ASSIGN =
    "insert into public.company_assignments (organisation_id, company_id, user_id) values ($1, $2, $3)";
  const assign = (org: string, company: string, user: string) =>
    [ASSIGN, [org, company, user]] as [string, string[]];

  it("an assignment needs a member of that organisation and a company of it", async () => {
    await inRolledBackTx(async (pg) => {
      await pg.query(...assign(orgA, companyA1, team));
      // Not a member of orgA.
      expect(
        (await failure(pg, ...assign(orgA, companyA1, outsider))).code,
      ).toBe("23503");
      // A company of another organisation.
      expect((await failure(pg, ...assign(orgA, companyB, team))).code).toBe(
        "23503",
      );
      // The same person twice on one company.
      expect((await failure(pg, ...assign(orgA, companyA1, team))).code).toBe(
        "23505",
      );
    });
  });

  it("a capability is one of the five, and needs an assignment", async () => {
    await inRolledBackTx(async (pg) => {
      const cap = (user: string, capability: string) =>
        failure(
          pg,
          "insert into public.capability_grants (organisation_id, company_id, user_id, capability) values ($1, $2, $3, $4)",
          [orgA, companyA1, user, capability],
        );
      // Not assigned yet.
      expect((await cap(team, "publish")).code).toBe("23503");
      await pg.query(...assign(orgA, companyA1, team));
      expect((await cap(team, "everything")).code).toBe("23514");
      await pg.query(
        "insert into public.capability_grants (organisation_id, company_id, user_id, capability) values ($1, $2, $3, 'publish')",
        [orgA, companyA1, team],
      );
      expect((await cap(team, "publish")).code).toBe("23505");
    });
  });

  it("a section grant needs an assignment, the company's own site and a valid section id", async () => {
    await inRolledBackTx(async (pg) => {
      const grant = (site: string, section: string) =>
        failure(
          pg,
          "insert into public.section_grants (organisation_id, company_id, site_id, user_id, section_id) values ($1, $2, $3, $4, $5)",
          [orgA, companyA1, site, team, section],
        );
      expect((await grant(siteA1, "hero-1")).code).toBe("23503");
      await pg.query(...assign(orgA, companyA1, team));
      // A site of another company of the same organisation.
      expect((await grant(siteA2, "hero-1")).code).toBe("23503");
      for (const bad of ["", "has space", "a/b", "x".repeat(65)]) {
        expect((await grant(siteA1, bad)).code, bad).toBe("23514");
      }
      await pg.query(
        "insert into public.section_grants (organisation_id, company_id, site_id, user_id, section_id) values ($1, $2, $3, $4, 'hero-1')",
        [orgA, companyA1, siteA1, team],
      );
    });
  });

  it("an assignment with grants cannot be deleted; memberships and companies are protected", async () => {
    await inRolledBackTx(async (pg) => {
      await pg.query(...assign(orgA, companyA1, team));
      await pg.query(
        "insert into public.capability_grants (organisation_id, company_id, user_id, capability) values ($1, $2, $3, 'restore')",
        [orgA, companyA1, team],
      );
      await pg.query(
        "insert into public.section_grants (organisation_id, company_id, site_id, user_id, section_id) values ($1, $2, $3, $4, 's1')",
        [orgA, companyA1, siteA1, team],
      );
      const refused = (text: string, params: unknown[]) =>
        failure(pg, text, params).then((e) => e.code);
      // No cascade anywhere: each of these must be taken apart in order.
      expect(
        await refused(
          "delete from public.company_assignments where user_id = $1",
          [team],
        ),
      ).toBe("23503");
      expect(
        await refused(
          "delete from public.memberships where organisation_id = $1 and user_id = $2",
          [orgA, team],
        ),
      ).toBe("23503");
      expect(
        await refused("delete from public.companies where id = $1", [
          companyA1,
        ]),
      ).toBe("23503");
      await pg.query("delete from public.section_grants where user_id = $1", [
        team,
      ]);
      await pg.query(
        "delete from public.capability_grants where user_id = $1",
        [team],
      );
      await pg.query(
        "delete from public.company_assignments where user_id = $1",
        [team],
      );
    });
  });
});

const base = () => ({ organisationId: orgA });

describe("the repository", () => {
  it("assigns a member, once, and lists the companies", async () => {
    await assignToCompany(db, {
      ...base(),
      companyId: companyA1,
      userId: team,
      assignedBy: admin,
    });
    await assignToCompany(db, {
      ...base(),
      companyId: companyA1,
      userId: team,
    });
    await assignToCompany(db, {
      ...base(),
      companyId: companyA2,
      userId: team,
    });
    const listed = await listAssignedCompanies(db, { ...base(), userId: team });
    expect([...listed].sort()).toEqual([companyA1, companyA2].sort());
    const { rows } = await withPg((pg) =>
      pg.query(
        "select assigned_by from public.company_assignments where company_id = $1 and user_id = $2",
        [companyA1, team],
      ),
    );
    // The repeat did not overwrite who gave the access.
    expect(rows[0].assigned_by).toBe(admin);
  });

  it("refuses a person from another organisation, and a company that is not the organisation's", async () => {
    await expect(
      assignToCompany(db, {
        ...base(),
        companyId: companyA1,
        userId: outsider,
      }),
    ).rejects.toMatchObject({ code: "not_a_member" });
    await expect(
      assignToCompany(db, { ...base(), companyId: companyB, userId: team }),
    ).rejects.toMatchObject({ code: "wrong_company" });
  });

  it("refuses malformed input before the database", async () => {
    await expect(
      assignToCompany(db, { ...base(), companyId: "nope", userId: team }),
    ).rejects.toBeInstanceOf(AccessError);
    await expect(
      setCapabilities(db, {
        ...base(),
        companyId: companyA1,
        userId: team,
        capabilities: ["root" as never],
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      setSectionGrants(db, {
        ...base(),
        companyId: companyA1,
        siteId: siteA1,
        userId: team,
        sectionIds: ["a,b)"],
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("sets capabilities exactly: adds, keeps, and takes away", async () => {
    const set = (capabilities: ("publish" | "restore" | "delete")[]) =>
      setCapabilities(db, {
        ...base(),
        companyId: companyA1,
        userId: team,
        capabilities,
      });
    const read = async () =>
      (await getCompanyAccess(db, {
        ...base(),
        companyId: companyA1,
        userId: team,
      }))!.capabilities;
    await set(["publish", "restore"]);
    expect(await read()).toEqual(["publish", "restore"]);
    await set(["restore", "delete"]);
    expect(await read()).toEqual(["delete", "restore"]);
    await set([]);
    expect(await read()).toEqual([]);
  });

  it("never grants a client the right to delete, and grants nothing without an assignment", async () => {
    await assignToCompany(db, {
      ...base(),
      companyId: companyA1,
      userId: client,
    });
    await expect(
      setCapabilities(db, {
        ...base(),
        companyId: companyA1,
        userId: client,
        capabilities: ["delete"],
      }),
    ).rejects.toMatchObject({ code: "client_cannot_delete" });
    const none = await getCompanyAccess(db, {
      ...base(),
      companyId: companyA1,
      userId: client,
    });
    expect(none?.capabilities).toEqual([]);
    // The admin has no assignment: nothing to hang a grant on.
    await expect(
      setCapabilities(db, {
        ...base(),
        companyId: companyA1,
        userId: admin,
        capabilities: ["publish"],
      }),
    ).rejects.toMatchObject({ code: "not_assigned" });
  });

  it("limits a person to sections of one site, and an empty list lifts the limit", async () => {
    const set = (sectionIds: string[], siteId = siteA1) =>
      setSectionGrants(db, {
        ...base(),
        companyId: companyA1,
        siteId,
        userId: team,
        sectionIds,
      });
    const read = async () =>
      (await getCompanyAccess(db, {
        ...base(),
        companyId: companyA1,
        userId: team,
      }))!.sectionGrants;
    await set(["hero-1", "about_1"]);
    expect(await read()).toEqual({ [siteA1]: ["about_1", "hero-1"] });
    await set(["about_1", "faq"]);
    expect(await read()).toEqual({ [siteA1]: ["about_1", "faq"] });
    // A site of another company is refused and changes nothing.
    await expect(set(["x"], siteA2)).rejects.toMatchObject({
      code: "wrong_company",
    });
    expect(await read()).toEqual({ [siteA1]: ["about_1", "faq"] });
    await set([]);
    expect(await read()).toEqual({});
  });

  it("a refused section write leaves the existing limit in place", async () => {
    await setSectionGrants(db, {
      ...base(),
      companyId: companyA1,
      siteId: siteA1,
      userId: team,
      sectionIds: ["only-this"],
    });
    // Not assigned to companyA2's... use a person who is not assigned at all.
    await expect(
      setSectionGrants(db, {
        ...base(),
        companyId: companyA1,
        siteId: siteA1,
        userId: randomUUID(),
        sectionIds: ["x"],
      }),
    ).rejects.toBeInstanceOf(AccessError);
    const a = await getCompanyAccess(db, {
      ...base(),
      companyId: companyA1,
      userId: team,
    });
    expect(a?.sectionGrants).toEqual({ [siteA1]: ["only-this"] });
  });

  it("reports role, assignment and grants; null for a person who is not a member", async () => {
    const a = await getCompanyAccess(db, {
      ...base(),
      companyId: companyA2,
      userId: team,
    });
    expect(a).toEqual({
      role: "team",
      assigned: true,
      capabilities: [],
      sectionGrants: {},
    });
    const adm = await getCompanyAccess(db, {
      ...base(),
      companyId: companyA1,
      userId: admin,
    });
    expect(adm).toMatchObject({ role: "admin", assigned: false });
    expect(
      await getCompanyAccess(db, {
        ...base(),
        companyId: companyA1,
        userId: outsider,
      }),
    ).toBeNull();
    // Another organisation's person is not read as a member of this one.
    expect(
      await listAssignedCompanies(db, { organisationId: orgB, userId: team }),
    ).toEqual([]);
  });

  it("taking a person off a company takes their grants with it", async () => {
    await setCapabilities(db, {
      ...base(),
      companyId: companyA1,
      userId: team,
      capabilities: ["publish"],
    });
    await setSectionGrants(db, {
      ...base(),
      companyId: companyA1,
      siteId: siteA1,
      userId: team,
      sectionIds: ["s1"],
    });
    await removeFromCompany(db, { companyId: companyA1, userId: team });
    const left = await withPg((pg) =>
      pg.query(
        `select (select count(*) from public.capability_grants where user_id = $1)::int
              + (select count(*) from public.section_grants where user_id = $1)::int as n`,
        [team],
      ),
    );
    expect(left.rows[0].n).toBe(0);
    const a = await getCompanyAccess(db, {
      ...base(),
      companyId: companyA1,
      userId: team,
    });
    expect(a).toEqual({
      role: "team",
      assigned: false,
      capabilities: [],
      sectionGrants: {},
    });
  });
});
