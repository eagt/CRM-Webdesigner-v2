import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeRoleAction,
  clearProviderAction,
  savePersonAccessAction,
  saveProviderAction,
} from "@/crm/admin/actions";
import { AdminError, ProviderFormError } from "@/crm/admin/admin";
import { NOT_ADMIN } from "@/crm/admin/form-state";

// P5.6: the server actions behind the admin screens. A server action is found
// by its id, not its address, so each one must refuse anyone who is not an
// administrator before it does anything. The logic they call is tested against
// the real database in `tests/integration/admin.test.ts`.

const mocks = vi.hoisted(() => ({
  resolveAdminContext: vi.fn(),
  changeRole: vi.fn(),
  savePersonAccess: vi.fn(),
  saveProvider: vi.fn(),
  clearProvider: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/crm/admin/context", () => ({
  resolveAdminContext: mocks.resolveAdminContext,
}));
vi.mock("@/crm/admin/admin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crm/admin/admin")>()),
  changeRole: mocks.changeRole,
  savePersonAccess: mocks.savePersonAccess,
  saveProvider: mocks.saveProvider,
  clearProvider: mocks.clearProvider,
}));

const CTX = { db: {}, organisationId: "org", adminId: "boss" };
const IDLE = { status: "idle" as const, message: null, issues: [] };
const form = (values: [string, string][]) => {
  const data = new FormData();
  for (const [key, value] of values) data.append(key, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveAdminContext.mockResolvedValue(CTX);
});

describe("anyone who is not an administrator", () => {
  it.each([
    [
      "changeRoleAction",
      () =>
        changeRoleAction(
          IDLE,
          form([
            ["userId", "u"],
            ["role", "admin"],
          ]),
        ),
    ],
    [
      "savePersonAccessAction",
      () => savePersonAccessAction(IDLE, form([["userId", "u"]])),
    ],
    [
      "saveProviderAction",
      () => saveProviderAction(IDLE, form([["kind", "claude"]])),
    ],
    ["clearProviderAction", () => clearProviderAction()],
  ])("is refused by %s before anything is called", async (_name, run) => {
    mocks.resolveAdminContext.mockResolvedValue(null);
    const state = await run();
    expect(state).toEqual({ status: "error", message: NOT_ADMIN, issues: [] });
    for (const fn of [
      mocks.changeRole,
      mocks.savePersonAccess,
      mocks.saveProvider,
      mocks.clearProvider,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("changeRoleAction", () => {
  it("passes the person and the role, and refreshes the screens", async () => {
    mocks.changeRole.mockResolvedValue(undefined);
    const state = await changeRoleAction(
      IDLE,
      form([
        ["userId", "u1"],
        ["role", "client"],
      ]),
    );
    expect(mocks.changeRole).toHaveBeenCalledWith(CTX, {
      userId: "u1",
      role: "client",
    });
    expect(state.status).toBe("saved");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin", "layout");
  });

  it("says the last administrator in words, without a stack or a code", async () => {
    mocks.changeRole.mockRejectedValue(
      new AdminError("last_admin", "internal detail"),
    );
    const state = await changeRoleAction(
      IDLE,
      form([
        ["userId", "u1"],
        ["role", "team"],
      ]),
    );
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/needs at least one administrator/);
    expect(state.message).not.toMatch(/internal detail|last_admin/);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("treats any other failure as 'try again'", async () => {
    mocks.changeRole.mockRejectedValue(new Error("connection reset"));
    const state = await changeRoleAction(
      IDLE,
      form([
        ["userId", "u1"],
        ["role", "team"],
      ]),
    );
    expect(state.message).toMatch(/could not be saved/);
    expect(state.message).not.toMatch(/connection reset/);
  });
});

describe("savePersonAccessAction", () => {
  it("reads the form into one request: assigned, each right, and each site's sections", async () => {
    mocks.savePersonAccess.mockResolvedValue(undefined);
    await savePersonAccessAction(
      IDLE,
      form([
        ["userId", "u1"],
        ["projectId", "p1"],
        ["assigned", "on"],
        ["capability", "publish"],
        ["capability", "delete"],
        ["limit:s1", "a"],
        ["limit:s1", "b"],
        ["limit:s2", "c"],
        ["somethingElse", "ignored"],
      ]),
    );
    expect(mocks.savePersonAccess).toHaveBeenCalledWith(CTX, {
      userId: "u1",
      projectId: "p1",
      assigned: true,
      capabilities: ["publish", "delete"],
      limits: { s1: ["a", "b"], s2: ["c"] },
    });
  });

  it("an unticked box is not assigned, with no rights and no limits", async () => {
    mocks.savePersonAccess.mockResolvedValue(undefined);
    await savePersonAccessAction(
      IDLE,
      form([
        ["userId", "u1"],
        ["projectId", "p1"],
      ]),
    );
    expect(mocks.savePersonAccess).toHaveBeenCalledWith(CTX, {
      userId: "u1",
      projectId: "p1",
      assigned: false,
      capabilities: [],
      limits: {},
    });
  });

  it("explains an administrator target and an invalid form", async () => {
    mocks.savePersonAccess.mockRejectedValueOnce(
      new AdminError("admin_has_everything", "x"),
    );
    expect((await savePersonAccessAction(IDLE, form([]))).message).toMatch(
      /every project/,
    );
    mocks.savePersonAccess.mockRejectedValueOnce(
      new AdminError("invalid", "x"),
    );
    expect((await savePersonAccessAction(IDLE, form([]))).message).toMatch(
      /not valid/,
    );
  });
});

describe("saveProviderAction", () => {
  it("passes what was typed, and a success carries no key", async () => {
    mocks.saveProvider.mockResolvedValue({ hasKey: true, keyHint: "WXYZ" });
    const state = await saveProviderAction(
      IDLE,
      form([
        ["kind", "openai_compatible"],
        ["baseUrl", "https://api.example.com/v1"],
        ["model", "m"],
        ["apiKey", "sk-secret-1234567890"],
        ["removeKey", "on"],
      ]),
    );
    expect(mocks.saveProvider).toHaveBeenCalledWith(CTX, {
      kind: "openai_compatible",
      baseUrl: "https://api.example.com/v1",
      model: "m",
      apiKey: "sk-secret-1234567890",
      removeKey: true,
    });
    expect(JSON.stringify(state)).not.toContain("secret");
    expect(state.status).toBe("saved");
  });

  it("turns each refusal into a sentence and the list of problems, never the key", async () => {
    const cases: [ProviderFormError, RegExp][] = [
      [
        new ProviderFormError("key_required", [
          "Enter the key again: a saved key is never sent to a new address.",
        ]),
        /^Enter the key again\.$/,
      ],
      [
        new ProviderFormError("invalid", ["Enter a model name."]),
        /^Check the settings/,
      ],
      [
        new ProviderFormError("encryption_not_configured", ["no secret"]),
        /cannot be stored on this server/,
      ],
      [
        new ProviderFormError("failed", [
          "The settings could not be saved. Try again.",
        ]),
        /could not be saved/,
      ],
    ];
    for (const [error, message] of cases) {
      mocks.saveProvider.mockRejectedValueOnce(error);
      const state = await saveProviderAction(
        IDLE,
        form([
          ["kind", "claude"],
          ["apiKey", "sk-secret-1234567890"],
        ]),
      );
      expect(state.status).toBe("error");
      expect(state.message).toMatch(message);
      expect(state.issues).toEqual(error.issues);
      expect(JSON.stringify(state)).not.toContain("sk-secret");
    }
  });
});

describe("clearProviderAction", () => {
  it("clears the choice and says the server's key is used again", async () => {
    mocks.clearProvider.mockResolvedValue(undefined);
    const state = await clearProviderAction();
    expect(mocks.clearProvider).toHaveBeenCalledWith(CTX);
    expect(state.message).toMatch(/server's own Claude key/);
  });
});
