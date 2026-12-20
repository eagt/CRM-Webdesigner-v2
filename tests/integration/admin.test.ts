import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getCompanyAccess } from "@/crm/access";
import {
  AdminError,
  ProviderFormError,
  changeRole,
  clearProvider,
  listPeople,
  loadPersonAccess,
  loadProviderScreen,
  saveProvider,
  savePersonAccess,
  type AdminContext,
} from "@/crm/admin/admin";
import { ENCRYPTION_SECRET_ENV } from "@/crm/secret-box";
import { createSite } from "@/crm/site-repository";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceClient, serviceDb, withPg } from "../helpers/supabase";

// P5.6: what an administrator can do, against the real local database and the
// real Auth admin API (so the addresses are real). The screens and the
// server actions on top are tested separately; this proves the logic and the
// organisation boundary.

const fixtures = new SiteFixtures();
const db = serviceDb();
const auth = serviceClient();
const studio: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
);
const env = { [ENCRYPTION_SECRET_ENV]: randomBytes(32).toString("base64") };

let org: string;
let otherOrg: string;
let companyA: string;
let companyB: string;
let siteA: string;
const run = randomUUID().slice(0, 8);
const ids = {} as Record<
  "boss" | "boss2" | "mate" | "client" | "foreign",
  string
>;
const emails = {} as typeof ids;
let ctx: AdminContext;

beforeAll(async () => {
  for (const key of ["boss", "boss2", "mate", "client", "foreign"] as const) {
    emails[key] = `p56-${key}-${run}@example.test`;
    const { data, error } = await auth.auth.admin.createUser({
      email: emails[key],
      password: "admin-test-password-1",
      email_confirm: true,
    });
    if (error) throw error;
    ids[key] = data.user.id;
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, ids.boss, "admin");
  await fixtures.member(org, ids.mate, "team");
  await fixtures.member(org, ids.client, "client");
  await fixtures.member(otherOrg, ids.foreign, "admin");
  companyA = await fixtures.company(org);
  companyB = await fixtures.company(org);
  const site = await createSite(db, {
    organisationId: org,
    companyId: companyA,
    spec: structuredClone(studio),
    authorId: ids.boss,
  });
  siteA = site.id;
  ctx = { db, organisationId: org, adminId: ids.boss };
});
afterAll(async () => {
  await fixtures.cleanup();
  for (const id of Object.values(ids)) await auth.auth.admin.deleteUser(id);
});

const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) =>
      e instanceof AdminError || e instanceof ProviderFormError
        ? e.code
        : "other",
  );

describe("people", () => {
  it("lists the organisation's people with their addresses, administrators first, and nobody else's", async () => {
    const people = await listPeople(ctx);
    expect(people.map((p) => [p.email, p.role])).toEqual([
      [emails.boss, "admin"],
      [emails.mate, "team"],
      [emails.client, "client"],
    ]);
  });

  it("changes a role, refuses the last administrator, and refuses people of another organisation", async () => {
    await changeRole(ctx, { userId: ids.mate, role: "client" });
    expect(
      (await listPeople(ctx)).find((p) => p.userId === ids.mate)?.role,
    ).toBe("client");
    await changeRole(ctx, { userId: ids.mate, role: "team" });

    expect(
      await code(changeRole(ctx, { userId: ids.boss, role: "team" })),
    ).toBe("last_admin");
    expect(
      await code(changeRole(ctx, { userId: ids.foreign, role: "team" })),
    ).toBe("not_found");
    expect(
      await code(changeRole(ctx, { userId: ids.mate, role: "owner" })),
    ).toBe("invalid");
    expect(await code(changeRole(ctx, { userId: "nope", role: "team" }))).toBe(
      "invalid",
    );
    // The other organisation's administrator is untouched.
    const { rows } = await withPg((pg) =>
      pg.query("select role from public.memberships where user_id = $1", [
        ids.foreign,
      ]),
    );
    expect(rows[0].role).toBe("admin");

    // With a second administrator the first may step down.
    await fixtures.member(org, ids.boss2, "admin");
    await changeRole(ctx, { userId: ids.boss, role: "team" });
    await changeRole(ctx, { userId: ids.boss, role: "admin" });
    await withPg((pg) =>
      pg.query("delete from public.memberships where user_id = $1", [
        ids.boss2,
      ]),
    );
  });

  it("refuses to make a person who may delete a client", async () => {
    await savePersonAccess(ctx, {
      userId: ids.mate,
      companyId: companyA,
      assigned: true,
      capabilities: ["delete"],
      limits: {},
    });
    expect(
      await code(changeRole(ctx, { userId: ids.mate, role: "client" })),
    ).toBe("has_delete_right");
    await savePersonAccess(ctx, {
      userId: ids.mate,
      companyId: companyA,
      assigned: false,
      capabilities: [],
      limits: {},
    });
    await changeRole(ctx, { userId: ids.mate, role: "client" });
    await changeRole(ctx, { userId: ids.mate, role: "team" });
  });
});

describe("a person's access", () => {
  const access = (userId: string, companyId = companyA) =>
    getCompanyAccess(db, { organisationId: org, companyId, userId });

  it("puts a team member on a company with exact rights and a section limit, then changes and removes them", async () => {
    const view0 = await loadPersonAccess(ctx, ids.mate);
    const a0 = view0.companies.find((p) => p.companyId === companyA)!;
    expect(a0).toMatchObject({ assigned: false, capabilities: [] });
    const site0 = a0.sites.find((s) => s.siteId === siteA)!;
    expect(site0.name).toBe("Studio North");
    expect(site0.limit).toBeNull();
    const sectionId = site0.sections[0].id;
    expect(site0.sections[0].label).toMatch(/^.+: \w+$/);

    await savePersonAccess(ctx, {
      userId: ids.mate,
      companyId: companyA,
      assigned: true,
      capabilities: ["publish", "restore"],
      limits: { [siteA]: [sectionId] },
    });
    expect(await access(ids.mate)).toMatchObject({
      assigned: true,
      capabilities: ["publish", "restore"],
      sectionGrants: { [siteA]: [sectionId] },
    });
    const seen = (await loadPersonAccess(ctx, ids.mate)).companies.find(
      (p) => p.companyId === companyA,
    )!;
    expect(seen.assigned).toBe(true);
    expect(seen.sites[0].limit).toEqual([sectionId]);

    // Change: other rights, no limit.
    await savePersonAccess(ctx, {
      userId: ids.mate,
      companyId: companyA,
      assigned: true,
      capabilities: ["add_reorder"],
      limits: {},
    });
    expect(await access(ids.mate)).toMatchObject({
      capabilities: ["add_reorder"],
      sectionGrants: {},
    });

    // Another company is separate.
    expect(await access(ids.mate, companyB)).toMatchObject({ assigned: false });

    // Off the company: rights and limits go with it.
    await savePersonAccess(ctx, {
      userId: ids.mate,
      companyId: companyA,
      assigned: false,
      capabilities: ["publish"],
      limits: {},
    });
    expect(await access(ids.mate)).toEqual({
      role: "team",
      assigned: false,
      capabilities: [],
      sectionGrants: {},
    });
  });

  it("gives a client the assignment only: no rights, no limits", async () => {
    await savePersonAccess(ctx, {
      userId: ids.client,
      companyId: companyA,
      assigned: true,
      capabilities: ["delete", "publish"],
      limits: { [siteA]: ["x"] },
    });
    expect(await access(ids.client)).toEqual({
      role: "client",
      assigned: true,
      capabilities: [],
      sectionGrants: {},
    });
  });

  it("has nothing to set for an administrator, and refuses what does not belong to this organisation", async () => {
    const base = {
      companyId: companyA,
      assigned: true,
      capabilities: [],
      limits: {},
    };
    expect(
      await code(savePersonAccess(ctx, { ...base, userId: ids.boss })),
    ).toBe("admin_has_everything");
    expect(
      await code(savePersonAccess(ctx, { ...base, userId: ids.foreign })),
    ).toBe("not_found");
    const foreignCompany = await fixtures.company(otherOrg);
    expect(
      await code(
        savePersonAccess(ctx, {
          ...base,
          userId: ids.mate,
          companyId: foreignCompany,
        }),
      ),
    ).toBe("failed");
    expect(
      await code(
        savePersonAccess(ctx, {
          ...base,
          userId: ids.mate,
          capabilities: ["root"],
        }),
      ),
    ).toBe("invalid");
    // Nothing was granted on the other organisation's company.
    const { rows } = await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.company_assignments where company_id = $1",
        [foreignCompany],
      ),
    );
    expect(rows[0].n).toBe(0);
  });
});

describe("the AI provider", () => {
  it("starts on the server's key, saves a service with a key it never shows, and keeps the key until the service changes", async () => {
    expect((await loadProviderScreen(ctx, {})).current).toBeNull();
    expect(
      (await loadProviderScreen(ctx, { AI_ALLOW_LOCAL_SERVICE: "true" }))
        .localAllowed,
    ).toBe(true);

    const view = await saveProvider(
      ctx,
      {
        kind: "openai_compatible",
        baseUrl: "https://api.example.com/v1",
        model: "small-model",
        apiKey: "sk-0123456789abcdef-WXYZ",
      },
      env,
    );
    expect(JSON.stringify(view)).not.toContain("0123456789");
    expect(view).toMatchObject({ hasKey: true, keyHint: "WXYZ" });
    expect(view.config).toEqual({
      kind: "openai_compatible",
      baseUrl: "https://api.example.com/v1",
      model: "small-model",
    });

    // Another model, no key typed: the key stays.
    const kept = await saveProvider(
      ctx,
      {
        kind: "openai_compatible",
        baseUrl: "https://api.example.com/v1",
        model: "other-model",
      },
      env,
    );
    expect(kept).toMatchObject({ hasKey: true, keyHint: "WXYZ" });

    // A new address needs the key again.
    const moved = await saveProvider(
      ctx,
      {
        kind: "openai_compatible",
        baseUrl: "https://elsewhere.example.com/v1",
        model: "other-model",
      },
      env,
    ).catch((e) => e);
    expect(moved).toBeInstanceOf(ProviderFormError);
    expect((moved as ProviderFormError).code).toBe("key_required");
    expect((moved as ProviderFormError).issues.join(" ")).toMatch(
      /Enter the key again/,
    );
    expect((await loadProviderScreen(ctx, env)).current?.config).toMatchObject({
      baseUrl: "https://api.example.com/v1",
    });

    // Remove the key, then the choice.
    expect(
      await saveProvider(
        ctx,
        {
          kind: "openai_compatible",
          baseUrl: "https://api.example.com/v1",
          model: "other-model",
          removeKey: true,
        },
        env,
      ),
    ).toMatchObject({ hasKey: false, keyHint: null });
    await clearProvider(ctx);
    expect((await loadProviderScreen(ctx, env)).current).toBeNull();
  });

  it("explains an invalid form in words, a missing Claude key, a local service, and a server with no secret", async () => {
    const form = async (
      input: unknown,
      e: Record<string, string | undefined> = env,
    ): Promise<ProviderFormError> => {
      const result = await saveProvider(ctx, input, e).catch((x) => x);
      if (!(result instanceof ProviderFormError))
        throw new Error("expected a refusal");
      return result;
    };
    const noModel = await form({
      kind: "openai_compatible",
      baseUrl: "https://api.example.com/v1",
      model: "",
    });
    expect(noModel).toMatchObject({ code: "invalid" });
    expect(noModel.issues.join(" ")).toMatch(/model/i);
    const claude = await form({ kind: "claude" });
    expect(claude).toMatchObject({ code: "key_required" });
    const local = await form({
      kind: "openai_compatible",
      baseUrl: "http://localhost:11434/v1",
      model: "m",
      apiKey: "local-key-1234",
    });
    expect(local).toMatchObject({ code: "invalid" });
    expect(local.issues.join(" ")).toMatch(/AI_ALLOW_LOCAL_SERVICE/);
    const noSecret = await form(
      { kind: "claude", apiKey: "sk-ant-0123456789" },
      {},
    );
    expect(noSecret).toMatchObject({ code: "encryption_not_configured" });
    expect(await form({ kind: "mystery" })).toMatchObject({ code: "invalid" });
    // Nothing from any of these was stored.
    expect((await loadProviderScreen(ctx, env)).current).toBeNull();
  });

  it("only touches the administrator's own organisation", async () => {
    await saveProvider(
      ctx,
      { kind: "claude", apiKey: "sk-ant-0123456789-abcd" },
      env,
    );
    const other: AdminContext = {
      db,
      organisationId: otherOrg,
      adminId: ids.foreign,
    };
    expect((await loadProviderScreen(other, env)).current).toBeNull();
    await clearProvider(other);
    expect((await loadProviderScreen(ctx, env)).current?.hasKey).toBe(true);
    await clearProvider(ctx);
  });
});
