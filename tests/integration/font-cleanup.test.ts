import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  FONT_GRACE_MS,
  TRASH_MS,
  sweepOrphanedFonts,
} from "@/crm/font-cleanup";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, getSite, saveSite } from "@/crm/site-repository";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, supabaseConfig } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// X.20: orphaned font uploads are taken out of use only when no saved version
// names them, they are older than the grace period, and they belong to the
// organisation being swept. They wait in a trash before they are deleted, and
// a save brings a trashed font back.

const fixtures = new SiteFixtures();
const db = serviceDb();
const bytes = new Uint8Array(
  readFileSync("tests/fixtures/fonts/test-font.woff2"),
);
let org: string, otherOrg: string, company: string, otherCompany: string;
let admin: string, siteId: string;
const later = () => Date.now() + FONT_GRACE_MS + 60_000;

async function putFont(organisationId: string, companyId: string) {
  const path = `org/${organisationId}/company/${companyId}/${randomUUID()}/font.woff2`;
  const { error } = await db.storage
    .from("media")
    .upload(path, bytes, { contentType: "font/woff2" });
  expect(error).toBeNull();
  return path;
}
const exists = async (path: string) =>
  (await db.storage.from("media").exists(path)).data === true;
const fileFor = (path: string) => ({
  path,
  url: `${supabaseConfig().apiUrl}/storage/v1/object/public/media/${path}`,
  licenceNote: "Licensed for export",
});

async function saveWith(path: string | null) {
  const current = await getSite(db, { organisationId: org, siteId });
  const spec = structuredClone(current.current.spec);
  spec.design.tokens.fonts.heading = path
    ? { family: "My Face", source: "upload", file: fileFor(path) }
    : { family: "Inter", source: "google" };
  return saveSite(db, {
    organisationId: org,
    siteId,
    baseVersion: current.current.version,
    spec,
    authorId: admin,
    changeSummary: "font",
  });
}

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = supabaseConfig().apiUrl;
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  admin = await fixtures.author();
  await fixtures.member(org, admin, "admin");
  company = await fixtures.company(org);
  otherCompany = await fixtures.company(otherOrg);
  const site = await createSite(db, {
    organisationId: org,
    companyId: company,
    authorId: admin,
    spec: validSpec(),
  });
  siteId = site.id;
});
afterAll(async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  await fixtures.cleanup();
});

it("keeps fonts inside the grace period, even when nothing names them", async () => {
  const fresh = await putFont(org, company);
  const result = await sweepOrphanedFonts(db, org, { now: Date.now() });
  expect(result.deleted).not.toContain(fresh);
  expect(await exists(fresh)).toBe(true);
  await db.storage.from("media").remove([fresh]);
});

it("deletes an old font nothing names, and keeps every font a saved version names, current or earlier", async () => {
  const orphan = await putFont(org, company);
  const inEarlier = await putFont(org, company);
  const inCurrent = await putFont(org, company);
  await saveWith(inEarlier);
  await saveWith(inCurrent);
  const result = await sweepOrphanedFonts(db, org, { now: later() });
  expect(result.deleted).toEqual([orphan]);
  expect(await exists(orphan)).toBe(false);
  expect(await exists(inEarlier)).toBe(true);
  expect(await exists(inCurrent)).toBe(true);
  await db.storage.from("media").remove([inEarlier, inCurrent]);
});

it("never touches another organisation's files, nor files that are not fonts", async () => {
  const foreign = await putFont(otherOrg, otherCompany);
  const image = `org/${org}/company/${company}/${randomUUID()}/photo.webp`;
  await db.storage
    .from("media")
    .upload(image, new Uint8Array([1, 2, 3]), { contentType: "image/webp" });
  const result = await sweepOrphanedFonts(db, org, { now: later() });
  expect(result.deleted).not.toContain(foreign);
  expect(await exists(foreign)).toBe(true);
  expect(await exists(image)).toBe(true);
  await db.storage.from("media").remove([foreign, image]);
});

it("refuses an organisation id that is not a UUID, and deletes nothing", async () => {
  const result = await sweepOrphanedFonts(db, "../x", { now: later() });
  expect(result).toEqual({ deleted: [], purged: 0, kept: 0 });
});

it("two sweeps at once both finish and the orphan is gone", async () => {
  const orphan = await putFont(org, company);
  const [a, b] = await Promise.all([
    sweepOrphanedFonts(db, org, { now: later() }),
    sweepOrphanedFonts(db, org, { now: later() }),
  ]);
  expect(a.deleted.length + b.deleted.length).toBeGreaterThanOrEqual(1);
  expect(await exists(orphan)).toBe(false);
});

it("a version saved while a sweep runs keeps its font, or the save is refused: never a dangling reference (5 tries)", async () => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const path = await putFont(org, company);
    const current = await getSite(db, { organisationId: org, siteId });
    const spec = structuredClone(current.current.spec);
    spec.design.tokens.fonts.heading = {
      family: "My Face",
      source: "upload",
      file: fileFor(path),
    };
    const actor = {
      db,
      organisationId: org,
      companyId: company,
      authorId: admin,
    };
    const [, saved] = await Promise.all([
      sweepOrphanedFonts(db, org, { now: later() }),
      saveVersionFor(actor, {
        siteId,
        baseVersion: current.current.version,
        summary: "Add font",
        spec,
      }),
    ]);
    const after = await getSite(db, { organisationId: org, siteId });
    const names = after.current.spec.design.tokens.fonts.heading.file?.path;
    if (saved.ok) expect(await exists(path)).toBe(true);
    else expect(names).not.toBe(path);
    await db.storage.from("media").remove([path]);
  }
});

it("refuses a save that names a font file that is no longer stored", async () => {
  const path = await putFont(org, company);
  await db.storage.from("media").remove([path]);
  const current = await getSite(db, { organisationId: org, siteId });
  const spec = structuredClone(current.current.spec);
  spec.design.tokens.fonts.body = {
    family: "My Face",
    source: "upload",
    file: fileFor(path),
  };
  expect(
    await saveVersionFor(
      { db, organisationId: org, companyId: company, authorId: admin },
      {
        siteId,
        baseVersion: current.current.version,
        summary: "Gone font",
        spec,
      },
    ),
  ).toEqual({ ok: false, reason: "invalid" });
});

it("a trashed font comes back when a save names it, and is deleted for good only after the trash period", async () => {
  const path = await putFont(org, company);
  const swept = await sweepOrphanedFonts(db, org, { now: later() });
  expect(swept.deleted).toContain(path);
  expect(await exists(path)).toBe(false);
  // Naming it in a save brings it back.
  const current = await getSite(db, { organisationId: org, siteId });
  const spec = structuredClone(current.current.spec);
  spec.design.tokens.fonts.heading = {
    family: "My Face",
    source: "upload",
    file: fileFor(path),
  };
  const saved = await saveVersionFor(
    { db, organisationId: org, companyId: company, authorId: admin },
    {
      siteId,
      baseVersion: current.current.version,
      summary: "Back again",
      spec,
    },
  );
  expect(saved.ok).toBe(true);
  expect(await exists(path)).toBe(true);
  // A second font stays in the trash past the trash period: gone for good.
  const other = await putFont(org, company);
  await sweepOrphanedFonts(db, org, { now: later() });
  const purge = await sweepOrphanedFonts(db, org, {
    now: later() + TRASH_MS + 60_000,
  });
  expect(purge.purged).toBeGreaterThanOrEqual(1);
  expect(await exists(other)).toBe(false);
  const again = await saveVersionFor(
    { db, organisationId: org, companyId: company, authorId: admin },
    {
      siteId,
      baseVersion: current.current.version + 1,
      summary: "Gone",
      spec: {
        ...spec,
        design: {
          ...spec.design,
          tokens: {
            ...spec.design.tokens,
            fonts: {
              ...spec.design.tokens.fonts,
              body: {
                family: "My Face",
                source: "upload",
                file: fileFor(other),
              },
            },
          },
        },
      },
    },
  );
  expect(again).toEqual({ ok: false, reason: "invalid" });
});
