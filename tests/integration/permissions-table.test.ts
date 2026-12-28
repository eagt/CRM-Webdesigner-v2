import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany, setCapabilities } from "@/crm/access";
import type { GenerationActor } from "@/crm/generation/actor";
import { submitClientAnswers } from "@/crm/client-questionnaire";
import { runGeneration } from "@/crm/generation/run";
import { publishSiteFor, unpublishSiteFor } from "@/crm/publish-site";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, getSite } from "@/crm/site-repository";
import {
  compareVersionFor,
  listHistoryFor,
  restoreVersionFor,
} from "@/crm/version-history";
import type { SiteSpec } from "@/spec";
import { createMockClaude } from "../mocks/claude";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  serviceClient,
  serviceDb,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";

/**
 * P5.8: the brief's permissions table (docs/project-brief.md, section 4), one
 * test per row and one expectation per role, on the real database with real
 * sign-ins.
 *
 * Each row is probed through the layer that really enforces it, and the layer
 * is named, because "enforced in Postgres" is true for some rows and not (yet)
 * for others:
 *   - POSTGRES: row-level security, privileges and triggers. Probed with the
 *     person's own session (PostgREST), or with the server's key for a trigger
 *     that fires for every role.
 *   - SERVER: the diff check on save and restore (`src/crm/save-permission.ts`,
 *     P5.5), which runs before any write. The database itself refuses a
 *     person's session every version write (P5.3), so these rows cannot be
 *     reached around the server by a signed-in person.
 * Rows whose feature does not exist yet are listed as `it.todo` with the task
 * that adds them, so the gap is visible rather than silent.
 *
 * Personas (all in organisation A unless said):
 *   admin; team (assigned, no extra rights); trusted (team, assigned, every
 *   right); client (assigned); stranger (team, NOT assigned); outsider (admin
 *   of organisation B).
 */

const fixtures = new SiteFixtures();
const admin = serviceClient();
const db = serviceDb();
const studio: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
);
// The fixture's warning colour is a hair under AA (4.44:1), which the
// pre-publish gate blocks; this table is about who may publish.
(
  studio as { design: { tokens: { colors: { states: { warning: string } } } } }
).design.tokens.colors.states.warning = "#8f4d00";

const PERSONAS = [
  "admin",
  "team",
  "trusted",
  "client",
  "stranger",
  "outsider",
] as const;
type Persona = (typeof PERSONAS)[number];
const ids = {} as Record<Persona, string>;
const sessions = {} as Record<Persona, SupabaseClient>;
const PASSWORD = "permissions-table-password-1";

let orgA: string;
let orgB: string;
let company: string;
let companyB: string;
let siteId: string;
let siteB: string;

const actor = (who: Persona): GenerationActor => ({
  db,
  organisationId: who === "outsider" ? orgB : orgA,
  companyId: company,
  authorId: ids[who],
});

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  const { apiUrl, publishableKey } = supabaseConfig();
  for (const key of PERSONAS) {
    const email = `p58-${key}-${run}@example.test`;
    const made = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (made.error) throw made.error;
    ids[key] = made.data.user.id;
    const session = createClient(apiUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await session.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (signedIn.error) throw signedIn.error;
    sessions[key] = session;
  }
  orgA = await fixtures.organisation();
  orgB = await fixtures.organisation();
  await fixtures.member(orgA, ids.admin, "admin");
  for (const key of ["team", "trusted", "stranger"] as const)
    await fixtures.member(orgA, ids[key], "team");
  await fixtures.member(orgA, ids.client, "client");
  await fixtures.member(orgB, ids.outsider, "admin");
  company = await fixtures.company(orgA);
  companyB = await fixtures.company(orgB);
  for (const key of ["team", "trusted", "client"] as const) {
    await assignToCompany(db, {
      organisationId: orgA,
      companyId: company,
      userId: ids[key],
    });
  }
  await setCapabilities(db, {
    organisationId: orgA,
    companyId: company,
    userId: ids.trusted,
    capabilities: [
      "design_tokens",
      "add_reorder",
      "delete",
      "publish",
      "restore",
    ],
  });
  siteId = (
    await createSite(db, {
      organisationId: orgA,
      companyId: company,
      spec: structuredClone(studio),
      authorId: ids.admin,
    })
  ).id;
  siteB = (
    await createSite(db, {
      organisationId: orgB,
      companyId: companyB,
      spec: structuredClone(studio),
      authorId: ids.outsider,
    })
  ).id;
  await fixtures.limits(orgA, {});
});

afterAll(async () => {
  await fixtures.cleanup();
  for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id);
});

type Expected = Record<Persona, boolean>;
const yes = true;
const no = false;

/** Save a change as `who` (SERVER layer). `true` when the version was written. */
async function saves(
  who: Persona,
  edit: (spec: SiteSpec) => void,
): Promise<boolean> {
  const now = (await getSite(db, { organisationId: orgA, siteId })).current;
  const spec = structuredClone(now.spec);
  edit(spec);
  const out = await saveVersionFor(actor(who), {
    siteId,
    baseVersion: now.version,
    summary: "Probe",
    spec,
  });
  return out.ok;
}

function expectAll(row: string, got: Record<Persona, boolean>, want: Expected) {
  for (const who of PERSONAS)
    expect(got[who], `${row}: ${who}`).toBe(want[who]);
}

async function probe(
  run: (who: Persona) => Promise<boolean>,
): Promise<Record<Persona, boolean>> {
  const result = {} as Record<Persona, boolean>;
  // Sequential and in a fixed order: a probe that succeeds writes a version the next one builds on.
  for (const who of PERSONAS) result[who] = await run(who);
  return result;
}

describe("Scope (POSTGRES)", () => {
  it("admin: all companies of the organisation; team: assigned; client: own; nobody: another organisation's", async () => {
    const second = await fixtures.company(orgA); // not assigned to team, trusted or client
    const visible = async (who: Persona) =>
      ((await sessions[who].from("companies").select("id")).data ?? []).map(
        (r) => r.id as string,
      );
    expect((await visible("admin")).sort()).toEqual([company, second].sort());
    for (const who of ["team", "trusted", "client"] as const)
      expect(await visible(who), who).toEqual([company]);
    expect(await visible("stranger")).toEqual([]);
    expect(await visible("outsider")).toEqual([companyB]);
  });
});

describe("View company and preview (POSTGRES)", () => {
  it("every role that has the company sees its site and its versions; a stranger and another organisation do not", async () => {
    const sees = await probe(async (who) => {
      const sites =
        (await sessions[who].from("sites").select("id").eq("id", siteId))
          .data ?? [];
      const versions =
        (
          await sessions[who]
            .from("site_versions")
            .select("version")
            .eq("site_id", siteId)
        ).data ?? [];
      return sites.length === 1 && versions.length >= 1;
    });
    expectAll("view", sees, {
      admin: yes,
      team: yes,
      trusted: yes,
      client: yes,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Comment, Approve, Export (not built yet)", () => {
  it.todo(
    "Comment and leave notes: all roles - Phase 6 (the review tables bring their own policies)",
  );
  it.todo("Approve or request changes: all roles - Phase 6");
  it.todo(
    "Export site and content: admin yes, team no, client on plan exit - Phase 8",
  );
});

describe("Complete the questionnaire (SERVER)", () => {
  it("admin, assigned team and the invited client may send answers for their company; a stranger and another organisation may not", async () => {
    const answers: unknown = JSON.parse(
      readFileSync(
        join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
        "utf8",
      ),
    );
    // A fresh company for each person (a company takes one submission).
    const sends = await probe(async (who) => {
      const own = await fixtures.company(orgA);
      if (who === "team" || who === "trusted" || who === "client") {
        await assignToCompany(db, {
          organisationId: orgA,
          companyId: own,
          userId: ids[who],
        });
      }
      const out = await submitClientAnswers(
        {
          db,
          organisationId: who === "outsider" ? orgB : orgA,
          authorId: ids[who],
        },
        { companyId: own, answers },
      );
      return out.ok;
    });
    expectAll("questionnaire", sends, {
      admin: yes,
      team: yes,
      trusted: yes,
      client: yes,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Start AI writing (SERVER)", () => {
  it("admin and assigned team yes; a client never; a stranger and another organisation no", async () => {
    // Allowed means "past the permission check": the mock AI has nothing to
    // say, so a permitted request ends in some other outcome, never `not_allowed`.
    const may = await probe(async (who) => {
      const now = (await getSite(db, { organisationId: orgA, siteId })).current;
      const out = await runGeneration(
        {
          actor: actor(who),
          ai: { client: createMockClaude([]) },
          sleep: async () => {},
        },
        { kind: "all", siteId, baseVersion: now.version },
      );
      // Another organisation's person does not even find the site (`not_found`).
      return out.ok || (out.code !== "not_allowed" && out.code !== "not_found");
    });
    expectAll("ai writing", may, {
      admin: yes,
      team: yes,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Edit content (SERVER, and POSTGRES for a client)", () => {
  it("admin, team and trusted may change a section's text; a client, a stranger and another organisation may not", async () => {
    let n = 0;
    const got = await probe((who) =>
      saves(who, (s) => {
        n += 1;
        s.pages[1].sections[0].content = {
          ...(s.pages[1].sections[0].content as object),
          heading: `Probe ${n}`,
        } as never;
      }),
    );
    // The outsider is in another organisation: the site is not theirs to find.
    expectAll("edit content", got, {
      admin: yes,
      team: yes,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });

  it("no signed-in session writes a version at all, whatever the role (POSTGRES)", async () => {
    for (const who of PERSONAS) {
      const r = await sessions[who].from("site_versions").insert({
        organisation_id: who === "outsider" ? orgB : orgA,
        site_id: who === "outsider" ? siteB : siteId,
        version: 99,
        spec: { schemaVersion: 1, meta: { version: 99 } },
        author_id: ids[who],
      });
      expect(r.error?.code, who).toBe("42501");
    }
  });
});

describe("Edit design tokens (SERVER)", () => {
  it("admin always, team only if granted", async () => {
    let n = 0;
    const got = await probe((who) =>
      saves(who, (s) => void (s.design.template = `probe-${++n}`)),
    );
    expectAll("design", got, {
      admin: yes,
      team: no,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Add or reorder sections (SERVER)", () => {
  it("admin always, team only if granted", async () => {
    const got = await probe((who) =>
      saves(who, (s) => void s.pages[0].sections.reverse()),
    );
    expectAll("reorder", got, {
      admin: yes,
      team: no,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Delete sections or content (SERVER, and POSTGRES for a client)", () => {
  it("admin always, team only if granted, a client never", async () => {
    const got = await probe((who) =>
      saves(who, (s) => void s.pages[0].sections.pop()),
    );
    expectAll("delete", got, {
      admin: yes,
      team: no,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });

  it("a client's removal is refused by the database even with the server's own key (POSTGRES)", async () => {
    const now = (await getSite(db, { organisationId: orgA, siteId })).current;
    const spec = structuredClone(now.spec) as unknown as {
      pages: { sections: unknown[] }[];
    };
    spec.pages[0].sections.pop();
    const r = await db.from("site_versions").insert({
      organisation_id: orgA,
      site_id: siteId,
      version: now.version + 1,
      spec: {
        ...spec,
        meta: { ...now.spec.meta, version: now.version + 1 },
      } as never,
      author_id: ids.client,
    });
    expect(r.error?.code).toBe("23001");
  });

  it("no session has DELETE on content, in any role (POSTGRES)", async () => {
    for (const who of ["admin", "team", "trusted", "client"] as const) {
      for (const table of ["sites", "site_versions", "companies"]) {
        const r = await sessions[who]
          .from(table)
          .delete()
          .not("created_at", "is", null);
        expect(r.error?.code, `${who} ${table}`).toBe("42501");
      }
    }
  });
});

describe("Publish or unpublish (SERVER)", () => {
  it("admin always, team only if granted", async () => {
    const got = await probe(async (who) => {
      const out = await publishSiteFor(actor(who), { siteId, version: 1 });
      if (out.ok) await unpublishSiteFor(actor(who), { siteId });
      return out.ok;
    });
    expectAll("publish", got, {
      admin: yes,
      team: no,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });
});

describe("View version history (POSTGRES for the rows, SERVER for the screen)", () => {
  it("admin, team and client (view only) see the history of their company; a stranger and another organisation do not", async () => {
    const got = await probe(
      async (who) => (await listHistoryFor(actor(who), { siteId })).ok,
    );
    expectAll("history", got, {
      admin: yes,
      team: yes,
      trusted: yes,
      client: yes,
      stranger: no,
      outsider: no,
    });
    const compare = await probe(
      async (who) =>
        (await compareVersionFor(actor(who), { siteId, version: 2 })).ok,
    );
    expectAll("history compare", compare, {
      admin: yes,
      team: yes,
      trusted: yes,
      client: yes,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Restore a previous version (SERVER)", () => {
  it("admin always, team only if granted, a client never", async () => {
    const got = await probe(async (who) => {
      const now = (await getSite(db, { organisationId: orgA, siteId })).current;
      const out = await restoreVersionFor(actor(who), {
        siteId,
        version: 1,
        baseVersion: now.version,
      });
      return out.ok;
    });
    expectAll("restore", got, {
      admin: yes,
      team: no,
      trusted: yes,
      client: no,
      stranger: no,
      outsider: no,
    });
  });
});

describe("Manage users and access (POSTGRES)", () => {
  it("only an administrator of the organisation changes who is on a company, what they may do, and (never from a session) who has which role", async () => {
    const row = (user: string) => ({
      organisation_id: orgA,
      company_id: company,
      user_id: user,
    });
    // Assigning the stranger: the one new row.
    const assign = async (who: Persona) => {
      const r = await sessions[who]
        .from("company_assignments")
        .insert(row(ids.stranger));
      if (!r.error) {
        await db
          .from("company_assignments")
          .delete()
          .eq("user_id", ids.stranger);
        return true;
      }
      return false;
    };
    const got = await probe(assign);
    expectAll("assign", got, {
      admin: yes,
      team: no,
      trusted: no,
      client: no,
      stranger: no,
      outsider: no,
    });

    const grant = async (who: Persona) => {
      const r = await sessions[who]
        .from("capability_grants")
        .insert({ ...row(ids.team), capability: "restore" });
      if (!r.error) {
        await db.from("capability_grants").delete().eq("user_id", ids.team);
        return true;
      }
      return false;
    };
    expectAll("grant", await probe(grant), {
      admin: yes,
      team: no,
      trusted: no,
      client: no,
      stranger: no,
      outsider: no,
    });

    // Roles: no session can change them; the server (admin screens) does.
    for (const who of PERSONAS) {
      const r = await sessions[who]
        .from("memberships")
        .update({ role: "admin" })
        .eq("user_id", ids[who])
        .select("role");
      expect(r.error?.code, `role ${who}`).toBe("42501");
    }
    // A person can read only their own membership; an administrator reads the organisation's.
    const members = async (who: Persona) =>
      ((await sessions[who].from("memberships").select("user_id")).data ?? [])
        .length;
    expect(await members("admin")).toBe(5);
    for (const who of [
      "team",
      "trusted",
      "client",
      "stranger",
      "outsider",
    ] as const) {
      expect(await members(who), who).toBe(1);
    }
  });
});

describe("Another organisation: no user reads or writes its rows or files (POSTGRES)", () => {
  const TABLES = [
    "organisations",
    "organisation_settings",
    "memberships",
    "companies",
    "sites",
    "site_versions",
    "ai_usage",
    "company_assignments",
    "capability_grants",
    "section_grants",
  ];
  const orgOf = (table: string) =>
    table === "organisations" ? "id" : "organisation_id";

  it("every table: each person sees only rows of their own organisation, in both directions", async () => {
    for (const who of PERSONAS) {
      const own = who === "outsider" ? orgB : orgA;
      const other = who === "outsider" ? orgA : orgB;
      for (const table of TABLES) {
        const r = await sessions[who]
          .from(table)
          .select("*")
          .eq(orgOf(table), other);
        expect(
          r.data ?? [],
          `${who} read ${table} of the other organisation`,
        ).toEqual([]);
        void own;
      }
    }
  });

  it("the other organisation's administrator cannot write into this one", async () => {
    const o = sessions.outsider;
    const attempts = [
      o.from("companies").insert({ organisation_id: orgA, name: "x" }),
      o.from("company_assignments").insert({
        organisation_id: orgA,
        company_id: company,
        user_id: ids.stranger,
      }),
      o.from("capability_grants").insert({
        organisation_id: orgA,
        company_id: company,
        user_id: ids.team,
        capability: "publish",
      }),
      o.from("section_grants").insert({
        organisation_id: orgA,
        company_id: company,
        site_id: siteId,
        user_id: ids.team,
        section_id: "x",
      }),
    ];
    for (const attempt of attempts)
      expect((await attempt).error?.code).toBe("42501");
    const rename = await o
      .from("companies")
      .update({ name: "Hacked" })
      .eq("id", company)
      .select("id");
    expect(rename.data ?? []).toEqual([]);
    const { rows } = await withPg((pg) =>
      pg.query("select name from public.companies where id = $1", [company]),
    );
    expect(rows[0].name).toBe("Test company");
  });

  it("the other organisation's administrator cannot save to, restore or read the history of this one's site", async () => {
    const now = (await getSite(db, { organisationId: orgA, siteId })).current;
    const forged = { ...actor("outsider"), organisationId: orgB };
    expect(
      (
        await saveVersionFor(forged, {
          siteId,
          baseVersion: now.version,
          summary: "x",
          spec: now.spec,
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await restoreVersionFor(forged, {
          siteId,
          version: 1,
          baseVersion: now.version,
        })
      ).ok,
    ).toBe(false);
    expect((await listHistoryFor(forged, { siteId })).ok).toBe(false);
    expect(
      (await getSite(db, { organisationId: orgA, siteId })).current.version,
    ).toBe(now.version);
  });

  it("files: media storage refuses another organisation's reads of the list, uploads, overwrites and removals (see media-storage.test.ts)", async () => {
    // The storage policies are exercised file by file in `media-storage.test.ts`
    // for every role. Here: the one cross-organisation case through this suite's users.
    const companyId = randomUUID();
    await withPg((pg) =>
      pg.query(
        "insert into public.companies (id, organisation_id, name) values ($1, $2, 'P5.8 files')",
        [companyId, orgA],
      ),
    );
    const folder = `org/${orgA}/company/${companyId}/p58`;
    const name = `${folder}/${randomUUID()}.png`;
    const png = new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    });
    const mine = await sessions.admin.storage
      .from("media")
      .upload(name, png, { contentType: "image/png" });
    try {
      // Another organisation's storage needs a membership in the real tables: the outsider has one in B.
      expect(mine.error).toBeNull();
      const theirs = sessions.outsider.storage.from("media");
      expect(
        (
          await theirs.upload(`${folder}/other.png`, png, {
            contentType: "image/png",
          })
        ).error,
      ).not.toBeNull();
      expect(
        (
          await theirs.upload(name, png, {
            contentType: "image/png",
            upsert: true,
          })
        ).error,
      ).not.toBeNull();
      expect((await theirs.list(folder)).data ?? []).toEqual([]);
      await theirs.remove([name]);
      const still = await admin.storage.from("media").list(folder);
      expect((still.data ?? []).map((o) => o.name)).toContain(
        name.split("/").pop(),
      );
      // And a client of this organisation cannot add or remove files.
      expect(
        (
          await sessions.client.storage
            .from("media")
            .upload(`${folder}/client.png`, png, {
              contentType: "image/png",
            })
        ).error,
      ).not.toBeNull();
    } finally {
      await admin.storage.from("media").remove([name]);
      await withPg((pg) =>
        pg.query("delete from public.companies where id = $1", [companyId]),
      );
    }
  });
});
