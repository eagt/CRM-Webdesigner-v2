import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { assignToCompany, setCapabilities } from "@/crm/access";
import { uploadFontFor } from "@/crm/font-upload";
import { createSite, getSite, saveSite } from "@/crm/site-repository";
import { saveVersionFor } from "@/crm/save-version";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, supabaseConfig } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

const fixtures = new SiteFixtures();
const db = serviceDb();
let org: string,
  company: string,
  siteId: string,
  admin: string,
  team: string,
  client: string,
  outsider: string,
  otherOrg: string;
const bytes = new Uint8Array(
  readFileSync("tests/fixtures/fonts/test-font.woff2"),
);
const actor = (authorId: string, organisationId = org) => ({
  db,
  organisationId,
  companyId: company,
  authorId,
});
const request = () => ({
  siteId,
  bytes,
  licenceNote: "Licensed for export",
  licenceConfirmed: true,
});

beforeAll(async () => {
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  admin = await fixtures.author();
  team = await fixtures.author();
  client = await fixtures.author();
  outsider = await fixtures.author();
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, client, "client");
  await fixtures.member(otherOrg, outsider, "admin");
  company = await fixtures.company(org);
  await assignToCompany(db, {
    organisationId: org,
    companyId: company,
    userId: team,
  });
  const site = await createSite(db, {
    organisationId: org,
    companyId: company,
    authorId: admin,
    spec: validSpec(),
  });
  siteId = site.id;
});
afterAll(() => fixtures.cleanup());

it("enforces role, company and design permission at upload", async () => {
  expect(
    (await uploadFontFor(actor(client), request(), supabaseConfig().apiUrl)).ok,
  ).toBe(false);
  expect(
    (
      await uploadFontFor(
        actor(outsider, otherOrg),
        request(),
        supabaseConfig().apiUrl,
      )
    ).ok,
  ).toBe(false);
  expect(
    (await uploadFontFor(actor(team), request(), supabaseConfig().apiUrl)).ok,
  ).toBe(false);
  await setCapabilities(db, {
    organisationId: org,
    companyId: company,
    userId: team,
    capabilities: ["design_tokens"],
  });
  expect(
    (
      await uploadFontFor(
        actor(team),
        { ...request(), licenceConfirmed: false },
        supabaseConfig().apiUrl,
      )
    ).ok,
  ).toBe(false);
  const result = await uploadFontFor(
    actor(team),
    request(),
    supabaseConfig().apiUrl,
  );
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.file.path).toMatch(
    new RegExp(`^org/${org}/company/${company}/[0-9a-f-]{36}/font\\.woff2$`),
  );
  const current = await getSite(db, { organisationId: org, siteId });
  const spec = structuredClone(current.current.spec);
  spec.design.tokens.fonts.heading = {
    family: "My Face",
    source: "upload",
    file: result.file,
  };
  process.env.NEXT_PUBLIC_SUPABASE_URL = supabaseConfig().apiUrl;
  expect(
    await saveVersionFor(actor(admin), {
      siteId,
      baseVersion: current.current.version,
      summary: "Add font",
      spec,
    }),
  ).toEqual({ ok: true, version: current.current.version + 1 });
  expect(
    (await getSite(db, { organisationId: org, siteId })).current.spec.design
      .tokens.fonts.heading,
  ).toEqual(spec.design.tokens.fonts.heading);
  const foreign = structuredClone(spec);
  const foreignPath = result.file.path.replace(org, otherOrg);
  foreign.design.tokens.fonts.heading = {
    family: "My Face",
    source: "upload",
    file: {
      path: foreignPath,
      url: result.file.url.replace(org, otherOrg),
      licenceNote: "Licensed",
    },
  };
  expect(
    await saveVersionFor(actor(admin), {
      siteId,
      baseVersion: current.current.version + 1,
      summary: "Foreign",
      spec: foreign,
    }),
  ).toEqual({ ok: false, reason: "invalid" });
  await expect(
    saveSite(db, {
      organisationId: org,
      siteId,
      baseVersion: current.current.version + 1,
      spec: foreign,
      authorId: admin,
    }),
  ).rejects.toMatchObject({ code: "invalid" });
  await expect(
    createSite(db, {
      organisationId: org,
      companyId: company,
      spec: foreign,
      authorId: admin,
    }),
  ).rejects.toMatchObject({ code: "invalid" });
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  await db.storage.from("media").remove([result.file.path]);
});
