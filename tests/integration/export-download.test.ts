import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSiteExport } from "@/crm/export/check";
import { downloadSiteExport } from "@/crm/export/download";
import { openExportAccess } from "@/crm/export/export-access";
import { ExportFormsError } from "@/export/forms";
import type { MediaFetcher } from "@/export/media";
import { withPg } from "../helpers/supabase";
import { mockFontFetcher } from "../helpers/font-fetcher";
import { ReviewFixture } from "../helpers/review-fixture";

// P9.8b: the two things the API routes do for a person, with the media from a
// fake fetcher: the check (a summary, nothing logged) and the download (the
// audit row first, then the zip). The routes themselves are in the e2e.

const f = new ReviewFixture();
beforeAll(() => f.setUp());
afterAll(() => f.tearDown());

const fetcher: MediaFetcher = {
  fetch: async () => new TextEncoder().encode("media"),
};
const deps = {
  sectionCss: [] as string[],
  fetcher,
  fontFetcher: mockFontFetcher(),
};
const body = (over = {}) => ({
  companyId: f.company,
  siteId: f.site,
  ...over,
});
const logged = async () =>
  (
    await withPg((pg) =>
      pg.query(
        "select actor_id, version, total_bytes, file_count, large from public.export_events where company_id = $1 and kind = 'exported' order by seq",
        [f.company],
      ),
    )
  ).rows;

describe("checkSiteExport", () => {
  it("summarises the package for an administrator and logs nothing", async () => {
    const out = await checkSiteExport(f.viewers.admin, body(), deps);
    if (!out.ok) throw new Error(`failed: ${out.code}`);
    expect(out).toMatchObject({
      siteName: "Studio North",
      version: 1,
      large: false,
    });
    expect(out.fileCount).toBeGreaterThan(0);
    expect(out.mediaCount).toBeGreaterThan(0);
    expect(out.totalBytes).toBeGreaterThan(0);
    expect(await logged()).toEqual([]);
  });

  it("says why not, in codes", async () => {
    expect(await checkSiteExport(f.viewers.team, body(), deps)).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect(await checkSiteExport(f.viewers.outsider, body(), deps)).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await checkSiteExport(f.viewers.admin, { nope: 1 }, deps)).toEqual({
      ok: false,
      code: "invalid",
    });
  });

  it("gives the form problems as plain data", async () => {
    const problems = [
      { page: "index.html", action: "", problem: "has no address" },
    ];
    const out = await checkSiteExport(f.viewers.admin, body(), {
      ...deps,
      build: async () => {
        throw new ExportFormsError(problems);
      },
    });
    expect(out).toEqual({ ok: false, code: "forms", problems });
  });
});

describe("a font that cannot be fetched (P9.10)", () => {
  const failing = { ...deps, fontFetcher: mockFontFetcher({ failOn: "file" }) };

  it("the check says so, and the download sends the person back with the reason, writing no audit row", async () => {
    expect(await checkSiteExport(f.viewers.admin, body(), failing)).toEqual({
      ok: false,
      code: "fonts",
    });
    const out = await downloadSiteExport(f.viewers.admin, body(), failing);
    expect(out).toEqual({
      ok: false,
      backTo: `/companies/${f.company}/export?failed=fonts`,
    });
  });
});

describe("downloadSiteExport", () => {
  it("logs the export first, then gives the zip, for an administrator", async () => {
    const out = await downloadSiteExport(f.viewers.admin, body(), deps);
    if (!out.ok) throw new Error(`failed: ${out.backTo}`);
    expect(out.fileName).toBe("studio-north.zip");
    const paths = Object.keys(unzipSync(out.zip));
    expect(paths[0]).toBe("README.md");
    expect(paths).toContain("site/index.html");
    expect(paths).toContain("data/spec.json");
    const rows = await logged();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: f.ids.admin,
      version: 1,
      large: false,
    });
    expect(Number(rows[0].total_bytes)).toBeGreaterThan(0);
    expect(rows[0].file_count).toBe(paths.length);
  });

  it("sends a refused person back with the reason, and logs nothing", async () => {
    const back = (id: string, code: string) =>
      `/companies/${id}/export?failed=${code}`;
    const before = (await logged()).length;
    expect(await downloadSiteExport(f.viewers.team, body(), deps)).toEqual({
      ok: false,
      backTo: back(f.company, "not_allowed"),
    });
    expect(await downloadSiteExport(f.viewers.client, body(), deps)).toEqual({
      ok: false,
      backTo: back(f.company, "not_allowed"),
    });
    expect(await downloadSiteExport(f.viewers.outsider, body(), deps)).toEqual({
      ok: false,
      backTo: back(f.company, "not_found"),
    });
    expect(await downloadSiteExport(null, body(), deps)).toEqual({
      ok: false,
      backTo: back(f.company, "not_found"),
    });
    expect(
      await downloadSiteExport(f.viewers.admin, { companyId: "x" }, deps),
    ).toEqual({ ok: false, backTo: "/companies" });
    expect(
      await downloadSiteExport(
        f.viewers.admin,
        { ...body(), siteId: "x" },
        deps,
      ),
    ).toEqual({ ok: false, backTo: back(f.company, "invalid") });
    expect((await logged()).length).toBe(before);
  });

  it("a form that cannot be exported sends the person back to see which", async () => {
    const out = await downloadSiteExport(f.viewers.admin, body(), {
      ...deps,
      build: async () => {
        throw new ExportFormsError([
          { page: "index.html", action: "", problem: "x" },
        ]);
      },
    });
    expect(out).toEqual({
      ok: false,
      backTo: `/companies/${f.company}/export?failed=forms`,
    });
  });

  it("a client exports once access is open, and the row is theirs", async () => {
    expect(
      (await openExportAccess(f.viewers.admin, { companyId: f.company })).ok,
    ).toBe(true);
    const before = (await logged()).length;
    const out = await downloadSiteExport(f.viewers.client, body(), deps);
    expect(out.ok).toBe(true);
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)?.actor_id).toBe(f.ids.client);
  });
});
