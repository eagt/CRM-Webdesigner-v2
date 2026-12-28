import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { GenerationActor } from "@/crm/generation/actor";
import {
  archiveCompany,
  archiveSite,
  unarchiveCompany,
  unarchiveSite,
} from "@/crm/archive";
import { loadPublishedSite } from "@/crm/public-site";
import { publishSiteFor, unpublishSiteFor } from "@/crm/publish-site";
import { saveVersionFor } from "@/crm/save-version";
import { createSite, getSite } from "@/crm/site-repository";
import type { Database } from "@/types/database.types";
import type { SiteSpec } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import { anonClient, serviceDb } from "../helpers/supabase";

// P11.2: the public route reads through `published_site(site)`, as the anon
// role. It must return the spec of the published version only, and nothing for
// a site that is not published, archived, or does not exist.

const fixtures = new SiteFixtures();
const db = serviceDb();
const anon = anonClient() as unknown as SupabaseClient<Database>;
const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;
studio.design.tokens.colors.states.warning = "#8f4d00";

let org: string;
let company: string;
let siteId: string;
let admin: string;
let actor: GenerationActor;

beforeAll(async () => {
  admin = await fixtures.author();
  org = await fixtures.organisation();
  await fixtures.member(org, admin, "admin");
  company = await fixtures.company(org);
  actor = { db, organisationId: org, companyId: company, authorId: admin };
  const created = await createSite(db, {
    organisationId: org,
    companyId: company,
    spec: structuredClone(studio),
    authorId: admin,
    changeSummary: "start",
  });
  siteId = created.id;
});
afterAll(() => fixtures.cleanup());

const served = () => loadPublishedSite(anon, { by: "id", siteId });
async function saveName(name: string) {
  const now = (await getSite(db, { organisationId: org, siteId })).current;
  const spec = structuredClone(now.spec);
  spec.meta.name = name;
  const out = await saveVersionFor(actor, {
    siteId,
    baseVersion: now.version,
    summary: name,
    spec,
  });
  if (!out.ok) throw new Error(out.reason);
  return out.version;
}

describe("the public read", () => {
  it("serves nothing while the pointer is null", async () => {
    expect(await served()).toBeNull();
  });

  it("serves the published version, not the newest, while a newer one is edited", async () => {
    const live = await saveName("Live name");
    expect((await publishSiteFor(actor, { siteId, version: live })).ok).toBe(
      true,
    );
    await saveName("Draft name, not live");
    const got = await served();
    expect(got?.version).toBe(live);
    expect(got?.spec.meta.name).toBe("Live name");
  });

  it("stops serving when the site is unpublished", async () => {
    expect((await unpublishSiteFor(actor, { siteId })).ok).toBe(true);
    expect(await served()).toBeNull();
  });

  it("serves nothing for an archived site or an archived company, and again once restored", async () => {
    const version = (await getSite(db, { organisationId: org, siteId })).current
      .version;
    await publishSiteFor(actor, { siteId, version });
    expect(await served()).not.toBeNull();
    await archiveSite(db, { organisationId: org, siteId });
    expect(await served()).toBeNull();
    await unarchiveSite(db, { organisationId: org, siteId });
    expect(await served()).not.toBeNull();
    await archiveCompany(db, { organisationId: org, companyId: company });
    expect(await served()).toBeNull();
    await unarchiveCompany(db, { organisationId: org, companyId: company });
    expect(await served()).not.toBeNull();
  });

  it("serves nothing for an id that does not exist", async () => {
    const none = await loadPublishedSite(anon, {
      by: "id",
      siteId: "00000000-0000-4000-8000-000000000000",
    });
    expect(none).toBeNull();
  });
});

describe("what the anon role can reach", () => {
  it("cannot read sites or versions directly", async () => {
    const sites = await anon.from("sites").select("id").eq("id", siteId);
    expect(sites.data ?? []).toEqual([]);
    const versions = await anon
      .from("site_versions")
      .select("version")
      .eq("site_id", siteId);
    expect(versions.data ?? []).toEqual([]);
  });

  it("gets back only the spec, the version and the ids: no author, no draft versions", async () => {
    const res = await anon.rpc("published_site", { p_site_id: siteId });
    expect(res.error).toBeNull();
    const row = (res.data ?? [])[0] as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual([
      "organisation_id",
      "site_id",
      "spec",
      "version",
    ]);
  });

  it("cannot list: one row at most, and only for the id asked", async () => {
    const res = await anon.rpc("published_site", { p_site_id: siteId });
    expect((res.data ?? []).length).toBeLessThanOrEqual(1);
  });
});
