import { afterEach, describe, expect, it, vi } from "vitest";
import AuthPreviewPage, {
  generateStaticParams,
} from "@/app/(app)/dev/auth/[state]/page";
import { AUTH_PREVIEW_STATES } from "@/crm/auth/auth-preview-states";

// P5.1: the /dev/auth/<state> previews exist only with the previews flag, and
// only for a state that exists.

afterEach(() => vi.unstubAllEnvs());

const NOT_FOUND = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;
const page = (state: string) =>
  AuthPreviewPage({
    params: Promise.resolve({ state }),
  } as Parameters<typeof AuthPreviewPage>[0]);

describe("the /dev/auth previews", () => {
  it("build one placeholder without the flag, and every state with it", () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    expect(generateStaticParams()).toEqual([{ state: "off" }]);
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    expect(generateStaticParams().map((p) => p.state)).toEqual([
      ...AUTH_PREVIEW_STATES,
    ]);
  });

  it("are a 404 without the flag", async () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    await expect(page("sign-in")).rejects.toThrow(NOT_FOUND);
  });

  it("are a 404 for a state that does not exist, even names on the prototype", async () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    for (const state of ["nope", "off", "constructor", "toString"]) {
      await expect(page(state), state).rejects.toThrow(NOT_FOUND);
    }
  });

  it("render every state with the flag", async () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    for (const state of AUTH_PREVIEW_STATES) {
      expect(await page(state), state).toBeTruthy();
    }
  });
});
