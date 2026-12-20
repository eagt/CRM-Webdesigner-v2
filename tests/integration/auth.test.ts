import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvite } from "@/crm/auth/invite";
import { findDefaultCompany, findMembership } from "@/crm/auth/membership";
import { actorFor, noCompanyFor } from "@/crm/auth/resolve-actor";
import {
  anonClient,
  serviceClient,
  serviceDb,
  withPg,
} from "../helpers/supabase";

// P5.1 against the real local Auth server and database: sign-up is closed,
// an invitation makes an account, a membership and a link that works once, and
// a signed-in person's actor is their own organisation's, never another's.

const ORG_A = "00000000-0000-4000-8000-0000000a5101";
const ORG_B = "00000000-0000-4000-8000-0000000b5101";
const ORG_EMPTY = "00000000-0000-4000-8000-0000000c5101";
const COMPANY_A = "00000000-0000-4000-8000-0000000a5102";
const COMPANY_B = "00000000-0000-4000-8000-0000000b5102";
const PASSWORD = "integration-password-1";
const email = (name: string) => `p51-${name}@example.test`;

const created: string[] = [];
const ids: Record<string, string> = {};

async function makeUser(name: string) {
  const { data, error } = await serviceClient().auth.admin.createUser({
    email: email(name),
    password: PASSWORD,
    email_confirm: true,
  });
  if (error) throw error;
  created.push(data.user.id);
  ids[name] = data.user.id;
  return { id: data.user.id, email: email(name) };
}

async function cleanup() {
  await withPg(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      "select id from auth.users where email like 'p51-%@example.test'",
    );
    const users = [...new Set([...created, ...rows.map((r) => r.id)])];
    await db.query(
      "delete from public.memberships where organisation_id = any($1)",
      [[ORG_A, ORG_B, ORG_EMPTY]],
    );
    await db.query("delete from public.companies where id = any($1)", [
      [COMPANY_A, COMPANY_B],
    ]);
    await db.query("delete from public.organisations where id = any($1)", [
      [ORG_A, ORG_B, ORG_EMPTY],
    ]);
    await db.query("delete from auth.users where id = any($1::uuid[])", [
      users,
    ]);
  });
}

let admin: { id: string; email: string };
let teamMember: { id: string; email: string };

beforeAll(async () => {
  await cleanup();
  await withPg(async (db) => {
    for (const [id, name] of [
      [ORG_A, "P5.1 A"],
      [ORG_B, "P5.1 B"],
      [ORG_EMPTY, "P5.1 no company"],
    ]) {
      await db.query(
        "insert into public.organisations (id, name) values ($1, $2)",
        [id, name],
      );
    }
    await db.query(
      "insert into public.companies (id, organisation_id, name, created_at) values ($1, $2, 'A company', now() - interval '1 day'), ($3, $2, 'A newer company', now()), ($4, $5, 'B company', now())",
      [
        COMPANY_A,
        ORG_A,
        "00000000-0000-4000-8000-0000000a5103",
        COMPANY_B,
        ORG_B,
      ],
    );
  });
  admin = await makeUser("admin");
  teamMember = await makeUser("team");
  await withPg(async (db) => {
    await db.query(
      "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'team')",
      [ORG_A, admin.id, teamMember.id],
    );
  });
});

afterAll(async () => {
  await db_cleanup();
});
async function db_cleanup() {
  // Companies created for the second company row are removed by organisation.
  await withPg(async (db) => {
    await db.query(
      "delete from public.companies where organisation_id = any($1)",
      [[ORG_A, ORG_B]],
    );
  });
  await cleanup();
}

describe("sign-up is closed", () => {
  it("refuses a visitor who tries to make an account", async () => {
    const { data, error } = await anonClient().auth.signUp({
      email: email("stranger"),
      password: PASSWORD,
    });
    expect(error?.code).toBe("signup_disabled");
    expect(data.user).toBeNull();
    const { data: users } = await serviceClient().auth.admin.listUsers();
    expect(users.users.some((u) => u.email === email("stranger"))).toBe(false);
  });
});

describe("password sign-in", () => {
  it("signs in with the right password and not with a wrong one", async () => {
    const good = await anonClient().auth.signInWithPassword({
      email: admin.email,
      password: PASSWORD,
    });
    expect(good.error).toBeNull();
    expect(good.data.user?.id).toBe(admin.id);
    const bad = await anonClient().auth.signInWithPassword({
      email: admin.email,
      password: "wrong-password-123",
    });
    expect(bad.error?.code).toBe("invalid_credentials");
    const unknown = await anonClient().auth.signInWithPassword({
      email: "nobody-p51@example.test",
      password: PASSWORD,
    });
    expect(unknown.error?.code).toBe("invalid_credentials");
  });

  it("refuses a person who sets a password shorter than the minimum, and keeps the old one", async () => {
    // The way a real person sets a password (a signed-in `updateUser`), not
    // the admin API, which the first version of this test used and which the
    // CI image does not check.
    const person = anonClient();
    const signedIn = await person.auth.signInWithPassword({
      email: admin.email,
      password: PASSWORD,
    });
    expect(signedIn.error).toBeNull();
    const { error } = await person.auth.updateUser({ password: "short" });
    expect(error?.code).toBe("weak_password");
    const still = await anonClient().auth.signInWithPassword({
      email: admin.email,
      password: PASSWORD,
    });
    expect(still.error).toBeNull();
  });
});

describe("createInvite (real Auth server)", () => {
  it("makes an account, a membership and a link that signs the person in once", async () => {
    const outcome = await createInvite(serviceDb(), admin, {
      email: email("client"),
      role: "client",
    });
    if (!outcome.ok) throw new Error(`invite failed: ${outcome.code}`);
    const query = new URLSearchParams(outcome.path.split("?")[1]);
    expect(outcome.path.startsWith("/auth/accept?")).toBe(true);
    expect(query.get("type")).toBe("invite");

    // The account exists, in the inviter's organisation, with the chosen role.
    const { data: list } = await serviceClient().auth.admin.listUsers();
    const user = list.users.find((u) => u.email === email("client"));
    expect(user).toBeTruthy();
    created.push(user!.id);
    expect(await findMembership(serviceDb(), user!.id)).toEqual({
      organisationId: ORG_A,
      role: "client",
    });

    // The link signs the person in, they choose a password, and use it.
    const person = anonClient();
    const verified = await person.auth.verifyOtp({
      type: "invite",
      token_hash: query.get("token_hash")!,
    });
    expect(verified.error).toBeNull();
    expect(verified.data.session).not.toBeNull();
    expect(
      (await person.auth.updateUser({ password: PASSWORD })).error,
    ).toBeNull();
    const again = await anonClient().auth.signInWithPassword({
      email: email("client"),
      password: PASSWORD,
    });
    expect(again.error).toBeNull();

    // It works only once.
    const reused = await anonClient().auth.verifyOtp({
      type: "invite",
      token_hash: query.get("token_hash")!,
    });
    expect(reused.error).not.toBeNull();
  });

  it("will not invite an address that already has an account, and changes nothing", async () => {
    const before = await withPg((db) =>
      db.query("select count(*)::int as n from public.memberships"),
    );
    const outcome = await createInvite(serviceDb(), admin, {
      email: teamMember.email,
      role: "admin",
    });
    expect(outcome).toEqual({ ok: false, code: "exists" });
    const after = await withPg((db) =>
      db.query("select count(*)::int as n from public.memberships"),
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
    expect(await findMembership(serviceDb(), teamMember.id)).toEqual({
      organisationId: ORG_A,
      role: "team",
    });
  });

  it("gives a new link, and keeps the account and role, when an invitation is still waiting", async () => {
    // Bug found by the end-to-end test: the second invite used to delete the
    // account the first one made.
    const first = await createInvite(serviceDb(), admin, {
      email: email("pending"),
      role: "team",
    });
    expect(first.ok).toBe(true);
    const { data: list } = await serviceClient().auth.admin.listUsers();
    const pending = list.users.find((u) => u.email === email("pending"))!;
    created.push(pending.id);

    const second = await createInvite(serviceDb(), admin, {
      email: email("pending"),
      role: "admin",
    });
    expect(second).toMatchObject({ ok: true, role: "team", reissued: true });
    const { data: after } = await serviceClient().auth.admin.getUserById(
      pending.id,
    );
    expect(after.user?.email).toBe(email("pending"));
    expect(await findMembership(serviceDb(), pending.id)).toEqual({
      organisationId: ORG_A,
      role: "team",
    });

    // The new link works; the first one was replaced.
    const token = (outcome: typeof first) =>
      outcome.ok
        ? new URLSearchParams(outcome.path.split("?")[1]).get("token_hash")!
        : "";
    const old = await anonClient().auth.verifyOtp({
      type: "invite",
      token_hash: token(first),
    });
    expect(old.error).not.toBeNull();
    const fresh = await anonClient().auth.verifyOtp({
      type: "invite",
      token_hash: token(second),
    });
    expect(fresh.error).toBeNull();
  });

  it("refuses a team member, and makes no account", async () => {
    const outcome = await createInvite(serviceDb(), teamMember, {
      email: email("sneaky"),
      role: "admin",
    });
    expect(outcome).toEqual({ ok: false, code: "not_allowed" });
    const { data: list } = await serviceClient().auth.admin.listUsers();
    expect(list.users.some((u) => u.email === email("sneaky"))).toBe(false);
  });

  it("invites into the inviter's own organisation only", async () => {
    // An administrator of B invites someone: the person lands in B, not A.
    const adminB = await makeUser("adminb");
    await withPg((db) =>
      db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, 'admin')",
        [ORG_B, adminB.id],
      ),
    );
    const outcome = await createInvite(serviceDb(), adminB, {
      email: email("inb"),
      role: "team",
    });
    expect(outcome.ok).toBe(true);
    const { data: list } = await serviceClient().auth.admin.listUsers();
    const user = list.users.find((u) => u.email === email("inb"))!;
    created.push(user.id);
    expect((await findMembership(serviceDb(), user.id))?.organisationId).toBe(
      ORG_B,
    );
  });
});

describe("actorFor (real database)", () => {
  it("is the person's organisation and its oldest company, with the person as author", async () => {
    const boss = await makeUser("boss");
    await withPg((db) =>
      db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, 'admin')",
        [ORG_A, boss.id],
      ),
    );
    const actor = await actorFor(serviceDb(), boss);
    expect(actor).toMatchObject({
      organisationId: ORG_A,
      companyId: COMPANY_A,
      authorId: boss.id,
    });
  });

  it("a team member's company is one they are assigned to, and with none there is no actor (P5.10)", async () => {
    // `teamMember` is on no company: nothing to write into.
    expect(await actorFor(serviceDb(), teamMember)).toBeNull();
    await withPg((db) =>
      db.query(
        "insert into public.company_assignments (organisation_id, company_id, user_id) values ($1, $2, $3)",
        [ORG_A, COMPANY_A, teamMember.id],
      ),
    );
    try {
      expect(await actorFor(serviceDb(), teamMember)).toMatchObject({
        organisationId: ORG_A,
        companyId: COMPANY_A,
        authorId: teamMember.id,
      });
    } finally {
      await withPg((db) =>
        db.query("delete from public.company_assignments where user_id = $1", [
          teamMember.id,
        ]),
      );
    }
  });

  it("never gives another organisation's company", async () => {
    const outsider = await makeUser("outsider");
    await withPg((db) =>
      db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, 'admin')",
        [ORG_B, outsider.id],
      ),
    );
    const actor = await actorFor(serviceDb(), outsider);
    expect(actor?.organisationId).toBe(ORG_B);
    expect(actor?.companyId).toBe(COMPANY_B);
    expect(await findDefaultCompany(serviceDb(), ORG_B)).toBe(COMPANY_B);
  });

  it("is null for an account with no membership", async () => {
    const loner = await makeUser("loner");
    expect(await actorFor(serviceDb(), loner)).toBeNull();
  });

  it("is null for an organisation with no company", async () => {
    const lonely = await makeUser("nocompany");
    await withPg((db) =>
      db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, 'admin')",
        [ORG_EMPTY, lonely.id],
      ),
    );
    expect(await actorFor(serviceDb(), lonely)).toBeNull();
  });

  it("says why there is no actor: no company, by role (X.7)", async () => {
    for (const [role, code] of [
      ["admin", "no_company"],
      ["team", "no_company"],
      ["client", "no_company_client"],
    ] as const) {
      const person = await makeUser(`nocompany${role}`);
      await withPg((db) =>
        db.query(
          "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, $3)",
          [ORG_EMPTY, person.id, role],
        ),
      );
      expect(await noCompanyFor(serviceDb(), person), role).toBe(code);
    }
    const stranger = await makeUser("nocompanystranger");
    expect(await noCompanyFor(serviceDb(), stranger)).toBeNull();
  });
});
