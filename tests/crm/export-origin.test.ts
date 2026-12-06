import { describe, expect, it } from "vitest";
import {
  exportMediaOrigin,
  exportTestOrigin,
  TEST_MEDIA_ORIGIN_ENV,
} from "@/crm/export/origin";

describe("exportMediaOrigin", () => {
  const api = "https://abc.supabase.co";

  it("is the storage host the app is configured with", () => {
    expect(exportMediaOrigin({ NEXT_PUBLIC_SUPABASE_URL: api })).toBe(api);
    expect(exportMediaOrigin({ NEXT_PUBLIC_SUPABASE_URL: `${api}/` })).toBe(
      api,
    );
  });

  it("is null when nothing is configured or the address is not http(s)", () => {
    expect(exportMediaOrigin({})).toBeNull();
    expect(
      exportMediaOrigin({ NEXT_PUBLIC_SUPABASE_URL: "ftp://x" }),
    ).toBeNull();
    expect(
      exportMediaOrigin({ NEXT_PUBLIC_SUPABASE_URL: "nonsense" }),
    ).toBeNull();
  });

  it("takes the test server only when it is plain http on this machine", () => {
    const env = (v: string, extra = {}) => ({
      NEXT_PUBLIC_SUPABASE_URL: api,
      [TEST_MEDIA_ORIGIN_ENV]: v,
      ...extra,
    });
    expect(exportMediaOrigin(env("http://127.0.0.1:3191"))).toBe(
      "http://127.0.0.1:3191",
    );
    expect(exportMediaOrigin(env("http://localhost:3191"))).toBe(
      "http://localhost:3191",
    );
    expect(exportMediaOrigin(env("https://127.0.0.1:3191"))).toBe(api);
    expect(exportMediaOrigin(env("http://evil.example"))).toBe(api);
    expect(exportMediaOrigin(env("http://10.0.0.5"))).toBe(api);
    // Never at Vercel.
    expect(
      exportMediaOrigin(env("http://127.0.0.1:3191", { VERCEL: "1" })),
    ).toBe(api);
  });
});

describe("exportTestOrigin (the fonts of the e2e, P9.10)", () => {
  const set = (v: string, extra = {}) => ({
    [TEST_MEDIA_ORIGIN_ENV]: v,
    ...extra,
  });

  it("is null unless the test server is plain http on this machine, and never at Vercel", () => {
    expect(exportTestOrigin({})).toBeNull();
    expect(exportTestOrigin(set("http://127.0.0.1:3191"))).toBe(
      "http://127.0.0.1:3191",
    );
    expect(exportTestOrigin(set("https://127.0.0.1:3191"))).toBeNull();
    expect(exportTestOrigin(set("http://evil.example"))).toBeNull();
    expect(
      exportTestOrigin(set("http://127.0.0.1:3191", { VERCEL: "1" })),
    ).toBeNull();
  });
});
