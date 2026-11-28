import { describe, expect, it, vi } from "vitest";
import { createInvite, inviteRequestSchema } from "@/crm/auth/invite";
import { fakeSupabase, type FakeResponse } from "../../helpers/fake-supabase";

// P5.1: an invitation is made only by an administrator, only into their own
// organisation, and the account and the membership are made together.

const ORG = "22222222-2222-4222-8222-222222222222";
const ADMIN = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "a@x.test" };
const NEW_USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const ok = (data: unknown): FakeResponse => ({ data, error: null });
const fail = (code: string): FakeResponse => ({
  data: null,
  error: { code, message: code },
});

function setup(options: {
  role?: string | null;
  link?: { data: unknown; error: { code?: string; message: string } | null };
  membershipInsert?: FakeResponse;
}) {
  const script: Record<string, FakeResponse[]> = {
    memberships: [
      ok(
        options.role === null
          ? []
          : [{ organisation_id: ORG, role: options.role ?? "admin" }],
      ),
    ],
  };
  if (options.membershipInsert) {
    script.memberships.push(options.membershipInsert);
  } else {
    script.memberships.push(ok(null));
  }
  const fake = fakeSupabase(script);
  const generateLink = vi.fn(
    async () =>
      options.link ?? {
        data: {
          user: { id: NEW_USER },
          properties: { hashed_token: "tok_abc" },
        },
        error: null,
      },
  );
  const deleteUser = vi.fn(async () => ({ data: null, error: null }));
  Object.assign(fake.db, { auth: { admin: { generateLink, deleteUser } } });
  return { ...fake, generateLink, deleteUser };
}

const request = { email: "New.Person@Example.test ", role: "client" };

describe("createInvite", () => {
  it("makes a one-use link and the membership, for an administrator, in their own organisation", async () => {
    const t = setup({});
    const outcome = await createInvite(t.db, ADMIN, request);
    expect(outcome).toEqual({
      ok: true,
      email: "new.person@example.test",
      role: "client",
      path: "/auth/accept?token_hash=tok_abc&type=invite",
    });
    expect(t.generateLink).toHaveBeenCalledExactlyOnceWith({
      type: "invite",
      email: "new.person@example.test",
    });
    const insert = t.calls[1].ops.find((op) => op.method === "insert");
    expect(insert?.args).toEqual([
      { organisation_id: ORG, user_id: NEW_USER, role: "client" },
    ]);
    expect(t.deleteUser).not.toHaveBeenCalled();
  });

  it("does nothing for nobody signed in", async () => {
    const t = setup({});
    expect(await createInvite(t.db, null, request)).toEqual({
      ok: false,
      code: "not_signed_in",
    });
    expect(t.calls).toHaveLength(0);
    expect(t.generateLink).not.toHaveBeenCalled();
  });

  it.each(["team", "client", null])(
    "refuses a person whose role is %s, before any account is made",
    async (role) => {
      const t = setup({ role });
      expect(await createInvite(t.db, ADMIN, request)).toEqual({
        ok: false,
        code: "not_allowed",
      });
      expect(t.generateLink).not.toHaveBeenCalled();
    },
  );

  it("refuses a request that is not an email and a known role, before any read", async () => {
    for (const bad of [
      {},
      { email: "nope", role: "client" },
      { email: "a@x.test", role: "owner" },
      { email: "a@x.test" },
      { email: "a@x.test", role: "client", organisation_id: "x" }.email, // not an object
      null,
    ]) {
      const t = setup({});
      expect(await createInvite(t.db, ADMIN, bad)).toEqual({
        ok: false,
        code: "invalid",
      });
      expect(t.calls).toHaveLength(0);
    }
  });

  it("ignores an organisation in the request: only the inviter's own is used", async () => {
    const t = setup({});
    await createInvite(t.db, ADMIN, {
      ...request,
      organisationId: "99999999-9999-4999-8999-999999999999",
      organisation_id: "99999999-9999-4999-8999-999999999999",
    });
    const insert = t.calls[1].ops.find((op) => op.method === "insert");
    expect(insert?.args[0]).toMatchObject({ organisation_id: ORG });
  });

  it("says an address that already has an account exists, and makes nothing", async () => {
    const t = setup({
      link: { data: null, error: { code: "email_exists", message: "x" } },
    });
    expect(await createInvite(t.db, ADMIN, request)).toEqual({
      ok: false,
      code: "exists",
    });
    expect(t.calls).toHaveLength(1); // only the inviter's membership was read
  });

  it("removes the account again when the membership cannot be written, so the invite can be repeated", async () => {
    const t = setup({ membershipInsert: fail("XX000") });
    expect(await createInvite(t.db, ADMIN, request)).toEqual({
      ok: false,
      code: "failed",
    });
    expect(t.deleteUser).toHaveBeenCalledExactlyOnceWith(NEW_USER);
  });

  it("gives a person with an invitation still waiting a new link, keeps their role, and deletes nothing", async () => {
    // Bug found by the end-to-end test: the first version removed the account
    // it had "just made", which for a pending invitation was the real one.
    const fake = fakeSupabase({
      memberships: [
        ok([{ organisation_id: ORG, role: "admin" }]),
        fail("23505"),
        ok([{ organisation_id: ORG, role: "team" }]),
      ],
    });
    const generateLink = vi.fn(async () => ({
      data: {
        user: { id: NEW_USER },
        properties: { hashed_token: "tok_new" },
      },
      error: null,
    }));
    const deleteUser = vi.fn();
    Object.assign(fake.db, { auth: { admin: { generateLink, deleteUser } } });
    expect(await createInvite(fake.db, ADMIN, request)).toEqual({
      ok: true,
      email: "new.person@example.test",
      role: "team", // not the "client" asked for now: the role they were invited with
      path: "/auth/accept?token_hash=tok_new&type=invite",
      reissued: true,
    });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("says exists, and deletes nothing, for an account that belongs to another organisation", async () => {
    const fake = fakeSupabase({
      memberships: [
        ok([{ organisation_id: ORG, role: "admin" }]),
        fail("23505"),
        ok([
          {
            organisation_id: "99999999-9999-4999-8999-999999999999",
            role: "team",
          },
        ]),
      ],
    });
    const deleteUser = vi.fn();
    Object.assign(fake.db, {
      auth: {
        admin: {
          generateLink: async () => ({
            data: {
              user: { id: NEW_USER },
              properties: { hashed_token: "t" },
            },
            error: null,
          }),
          deleteUser,
        },
      },
    });
    expect(await createInvite(fake.db, ADMIN, request)).toEqual({
      ok: false,
      code: "exists",
    });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("fails without a link when the Auth server gives no token", async () => {
    const t = setup({
      link: { data: { user: { id: NEW_USER }, properties: {} }, error: null },
    });
    expect(await createInvite(t.db, ADMIN, request)).toEqual({
      ok: false,
      code: "failed",
    });
  });

  it("fails when the inviter's membership cannot be read", async () => {
    const fake = fakeSupabase({ memberships: [fail("XX000")] });
    expect(await createInvite(fake.db, ADMIN, request)).toEqual({
      ok: false,
      code: "failed",
    });
  });
});

describe("inviteRequestSchema", () => {
  it("lowercases and trims the email", () => {
    expect(
      inviteRequestSchema.parse({ email: "  A@B.TEST ", role: "team" }),
    ).toEqual({ email: "a@b.test", role: "team" });
  });
});
