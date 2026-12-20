import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  inviteAction,
  setPasswordAction,
  signInAction,
  signOutAction,
} from "@/crm/auth/actions";
import { CHECK_FAILED, CHECK_NOT_DONE } from "@/crm/auth/turnstile-messages";

// P5.1: the sign-in, sign-out, set-password and invite actions, with the
// session and the Auth server replaced by fakes.

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  updateUser: vi.fn(),
  createSessionClient: vi.fn(),
  getSignedInUser: vi.fn(),
  createServiceClient: vi.fn(),
  createInvite: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT ${to}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/crm/auth/session", () => ({
  createSessionClient: mocks.createSessionClient,
  getSignedInUser: mocks.getSignedInUser,
}));
vi.mock("@/crm/auth/service-client", () => ({
  createServiceClient: mocks.createServiceClient,
}));
vi.mock("@/crm/auth/invite", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crm/auth/invite")>()),
  createInvite: mocks.createInvite,
}));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const START = { error: null };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createSessionClient.mockResolvedValue({
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      updateUser: mocks.updateUser,
    },
  });
  mocks.getSignedInUser.mockResolvedValue({ id: "u1", email: "a@x.test" });
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.updateUser.mockResolvedValue({ error: null });
});

describe("signInAction with Turnstile (P5.11)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("hands the token to Supabase Auth, which verifies it", async () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "site-key");
    await expect(
      signInAction(
        START,
        form({ email: "a@x.test", password: "pw", captchaToken: "tok-1" }),
      ),
    ).rejects.toThrow("REDIRECT /account");
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "a@x.test",
      password: "pw",
      options: { captchaToken: "tok-1" },
    });
  });

  it("refuses without a call when a site key is set and no token came", async () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "site-key");
    const result = await signInAction(
      START,
      form({ email: "a@x.test", password: "pw" }),
    );
    expect(result).toEqual({
      error: CHECK_NOT_DONE,
      email: "a@x.test",
    });
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("says the check did not pass when Supabase Auth refuses the token", async () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "site-key");
    mocks.signInWithPassword.mockResolvedValue({
      error: { status: 400, code: "captcha_failed" },
    });
    const result = await signInAction(
      START,
      form({ email: "a@x.test", password: "pw", captchaToken: "bad" }),
    );
    expect(result).toEqual({ error: CHECK_FAILED, email: "a@x.test" });
  });

  it("sends no options and asks for no token when no site key is set", async () => {
    vi.stubEnv("TURNSTILE_SITE_KEY", "");
    await expect(
      signInAction(START, form({ email: "a@x.test", password: "pw" })),
    ).rejects.toThrow("REDIRECT /account");
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "a@x.test",
      password: "pw",
    });
  });
});

describe("signInAction", () => {
  it("signs in and goes to the path asked for", async () => {
    await expect(
      signInAction(
        START,
        form({
          email: " A@X.test ",
          password: "pw-long-enough",
          next: "/questionnaire",
        }),
      ),
    ).rejects.toThrow("REDIRECT /questionnaire");
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "a@x.test",
      password: "pw-long-enough",
    });
  });

  it.each(["//evil.example", "https://evil.example", "/\\evil", ""])(
    "never follows a next of %j out of this site",
    async (next) => {
      await expect(
        signInAction(START, form({ email: "a@x.test", password: "p", next })),
      ).rejects.toThrow("REDIRECT /account");
    },
  );

  it("gives one answer for a wrong password and an unknown email, and keeps the email", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      error: { status: 400, code: "invalid_credentials" },
    });
    const result = await signInAction(
      START,
      form({ email: "a@x.test", password: "wrong" }),
    );
    expect(result).toEqual({
      error: "The email or the password is not right.",
      email: "a@x.test",
    });
    expect(JSON.stringify(result)).not.toContain("wrong");
  });

  it("says to wait when the Auth server limits the attempts", async () => {
    mocks.signInWithPassword.mockResolvedValue({ error: { status: 429 } });
    const result = await signInAction(
      START,
      form({ email: "a@x.test", password: "p" }),
    );
    expect(result.error).toMatch(/Too many attempts/);
  });

  it("does not call the Auth server without both fields", async () => {
    for (const values of [
      {},
      { email: "a@x.test" },
      { password: "p" },
    ] as Record<string, string>[]) {
      expect((await signInAction(START, form(values))).error).toBe(
        "Enter your email and your password.",
      );
    }
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("says sign-in is not set up when Supabase is not configured", async () => {
    mocks.createSessionClient.mockResolvedValue(null);
    expect(
      (await signInAction(START, form({ email: "a@x.test", password: "p" })))
        .error,
    ).toBe("Sign-in is not set up on this server.");
  });
});

describe("signOutAction", () => {
  it("signs out this browser and goes to sign-in", async () => {
    await expect(signOutAction()).rejects.toThrow("REDIRECT /sign-in");
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

describe("setPasswordAction", () => {
  const good = "a-long-enough-password";

  it("saves a good password for the signed-in person and goes to the account", async () => {
    await expect(
      setPasswordAction(START, form({ password: good, confirm: good })),
    ).rejects.toThrow("REDIRECT /account?password=saved");
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: good });
  });

  // P5.9: an invited client goes on to their company's questionnaire, and only there.
  it("goes on to the questionnaire a client's invitation carried", async () => {
    const next =
      "/companies/11111111-1111-4111-8111-111111111111/questionnaire";
    await expect(
      setPasswordAction(START, form({ password: good, confirm: good, next })),
    ).rejects.toThrow(`REDIRECT ${next}`);
  });

  it.each([
    "/admin",
    "https://evil.example/x",
    "//evil.example",
    "/companies/11111111-1111-4111-8111-111111111111/editor",
    "/companies/x/questionnaire",
  ])("ignores any other `next` (%s) and goes to the account", async (next) => {
    await expect(
      setPasswordAction(START, form({ password: good, confirm: good, next })),
    ).rejects.toThrow("REDIRECT /account?password=saved");
  });

  it.each([
    ["too short", { password: "short", confirm: "short" }, /at least 10/],
    [
      "too long",
      { password: "x".repeat(73), confirm: "x".repeat(73) },
      /at most 72/,
    ],
    ["not confirmed", { password: good, confirm: `${good}!` }, /not the same/],
  ])(
    "refuses a password that is %s, without calling the server",
    async (_n, values, message) => {
      expect((await setPasswordAction(START, form(values))).error).toMatch(
        message,
      );
      expect(mocks.updateUser).not.toHaveBeenCalled();
    },
  );

  it("refuses when nobody is signed in", async () => {
    mocks.getSignedInUser.mockResolvedValue(null);
    expect(
      (await setPasswordAction(START, form({ password: good, confirm: good })))
        .error,
    ).toMatch(/session ended/);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it.each([
    ["same_password", /have not used/],
    ["weak_password", /too weak/],
    ["unexpected", /could not be saved/],
  ])("explains %s", async (code, message) => {
    mocks.updateUser.mockResolvedValue({ error: { code } });
    expect(
      (await setPasswordAction(START, form({ password: good, confirm: good })))
        .error,
    ).toMatch(message);
  });
});

describe("inviteAction", () => {
  it("hands the form and the signed-in person to createInvite, nothing else", async () => {
    const db = { name: "service" };
    mocks.createServiceClient.mockReturnValue(db);
    mocks.createInvite.mockResolvedValue({ ok: true });
    const state = await inviteAction(
      { outcome: null },
      form({
        email: "n@x.test",
        role: "client",
        companyId: "p-1",
        organisationId: "evil",
      }),
    );
    expect(state).toEqual({ outcome: { ok: true } });
    // The company is a choice on the form (checked by `createInvite` against
    // the administrator's own organisation); the organisation is not.
    expect(mocks.createInvite).toHaveBeenCalledExactlyOnceWith(
      db,
      { id: "u1", email: "a@x.test" },
      { email: "n@x.test", role: "client", companyId: "p-1" },
    );
  });

  it("fails, and invites nobody, when the server has no service key", async () => {
    mocks.createServiceClient.mockReturnValue(null);
    expect(await inviteAction({ outcome: null }, form({}))).toEqual({
      outcome: { ok: false, code: "failed" },
    });
    expect(mocks.createInvite).not.toHaveBeenCalled();
  });
});
