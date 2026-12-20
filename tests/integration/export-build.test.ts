import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSiteExport } from "@/crm/export/build";
import { openExportAccess } from "@/crm/export/export-access";
import { ExportFormsError } from "@/export/forms";
import type { MediaFetcher } from "@/export/media";
import { mockFontFetcher } from "../helpers/font-fetcher";
import { ReviewFixture } from "../helpers/review-fixture";

// P9.8b: building an export for a person. Who may, which site, and the
// outcomes the screen and the route show. The package itself is tested in
// tests/export; the media come from a fake fetcher here.

const f = new ReviewFixture();
beforeAll(() => f.setUp());
afterAll(() => f.tearDown());

const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(3) };
const deps = {
  sectionCss: [] as string[],
  fetcher,
  fontFetcher: mockFontFetcher(),
};
const ask = (who: keyof typeof f.viewers, over = {}) =>
  buildSiteExport(
    f.viewers[who],
    { companyId: f.company, siteId: f.site, ...over },
    deps,
  );

describe("buildSiteExport", () => {
  it("builds for an administrator, with the site's name and version", async () => {
    const out = await ask("admin");
    if (!out.ok) throw new Error(`failed: ${out.code}`);
    expect(out.siteName).toBe("Studio North");
    expect(out.version).toBe(1);
    expect(out.pkg.files.length).toBeGreaterThan(0);
    expect(out.pkg.readme.path).toBe("README.md");
  });

  it("refuses a team member and a client while access is closed", async () => {
    expect(await ask("team")).toEqual({ ok: false, code: "not_allowed" });
    expect(await ask("client")).toEqual({ ok: false, code: "not_allowed" });
  });

  it("lets the client build once an administrator has opened access", async () => {
    expect(
      (await openExportAccess(f.viewers.admin, { companyId: f.company })).ok,
    ).toBe(true);
    expect((await ask("client")).ok).toBe(true);
    expect(await ask("team")).toEqual({ ok: false, code: "not_allowed" });
  });

  it("knows nothing of other companies, other organisations or a bad request", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(await ask(who), who).toEqual({ ok: false, code: "not_found" });
    }
    expect(await ask("admin", { siteId: f.siteOff })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await ask("admin", { siteId: f.siteOther })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await ask("admin", { siteId: "nope" })).toEqual({
      ok: false,
      code: "invalid",
    });
  });

  it("reports the forms that would post to our servers, with their pages", async () => {
    const problems = [
      { page: "contact/index.html", action: "/api/form", problem: "relative" },
    ];
    const out = await buildSiteExport(
      f.viewers.admin,
      { companyId: f.company, siteId: f.site },
      {
        ...deps,
        build: async () => {
          throw new ExportFormsError(problems);
        },
      },
    );
    expect(out).toEqual({ ok: false, code: "forms", problems });
  });

  it("a build that fails for any other reason is a plain failure", async () => {
    const out = await buildSiteExport(
      f.viewers.admin,
      { companyId: f.company, siteId: f.site },
      {
        ...deps,
        build: async () => {
          throw new Error("no network");
        },
      },
    );
    expect(out).toEqual({ ok: false, code: "failed" });
  });

  it("a font that cannot be fetched is its own failure, and no package is built", async () => {
    const out = await buildSiteExport(
      f.viewers.admin,
      { companyId: f.company, siteId: f.site },
      { ...deps, fontFetcher: mockFontFetcher({ failOn: "css" }) },
    );
    expect(out).toEqual({ ok: false, code: "fonts" });
  });
});
