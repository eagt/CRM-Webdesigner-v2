import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSiteAction } from "@/crm/generation/actions";
import { FAILURE } from "@/crm/generation/strings";
import { importSiteAction, readSiteAction } from "@/crm/site-import/actions";
import { FAILURE as IMPORT_FAILURE } from "@/crm/site-import/strings";

// X.7: "You are not signed in" was shown to a signed-in person whose
// organisation had no company. The unscoped actions say which it is.

const mocks = vi.hoisted(() => ({ missing: vi.fn() }));
vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: async () => null,
  resolveNoCompany: mocks.missing,
}));

beforeEach(() => mocks.missing.mockReset());

const actions = [
  ["generateSiteAction", () => generateSiteAction({})],
  ["readSiteAction", () => readSiteAction({})],
  ["importSiteAction", () => importSiteAction({})],
] as const;

describe.each(actions)("%s with no actor", (name, run) => {
  it.each(["no_company", "no_company_client"] as const)(
    "answers %s",
    async (code) => {
      mocks.missing.mockResolvedValue(code);
      const out = await run();
      expect(out).toMatchObject(
        name === "generateSiteAction"
          ? { ok: false, code }
          : { ok: false, failure: { code } },
      );
    },
  );

  it("does not say there is no company to someone who is not signed in", async () => {
    mocks.missing.mockResolvedValue(null);
    const out = await run();
    expect(out.ok).toBe(false);
    expect(JSON.stringify(out)).not.toContain("no_company");
  });
});

describe("the words", () => {
  it.each([FAILURE, IMPORT_FAILURE])(
    "name the cause and the next step",
    (f) => {
      expect(f.no_company.title).toBe("Create a company first");
      expect(f.no_company.body).not.toMatch(/sign(ed)? in/i);
      expect(f.no_company_client.title).toBe("There is no company yet");
      expect(f.no_company_client.body).toContain("Ask an administrator");
    },
  );
});
