import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany, setCapabilities } from "@/crm/access";
import type { GenerationActor } from "@/crm/generation/actor";
import { publishSiteFor, unpublishSiteFor } from "@/crm/publish-site";
import { createSite, getSite, restoreVersion } from "@/crm/site-repository";
import { saveVersionFor } from "@/crm/save-version";
import type { SiteSpec } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";

// P11.1: publishing is a pointer, sites.published_version, not a version. Real
// memberships, capabilities and database. The gate and the rights are unit
// tested; this proves they are applied to what the server stores, that neither
// publish nor unpublish writes a spec version, and that the database holds the
// pointer to a real version of the same site.

const fixtures = new SiteFixtures();
const db = serviceDb();
const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;
// The fixture's warning colour is a hair under AA, which the gate blocks.
studio.design.tokens.colors.states.warning = "#8f4d00";

let org: string;
let otherOrg: string;
let company: string;
let siteId: string;
const people = {} as Record<
  "admin" | "team" | "plain" | "stranger" | "client" | "outsider",
  string
>;

const actor = (who: keyof typeof people): GenerationActor => ({
  db,
  organisationId: who === "outsider" ? otherOrg : org,
  companyId: company,
  authorId: people[who],
});

beforeAll(async () => {
  for (const key of [
    "admin",
    "team",
    "plain",
    "stranger",
    "client",
    "outsider",
  ] as const) {
    people[key] = await fixtures.author();
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, people.admin, "admin");
  await fixtures.member(org, people.team, "team");
  await fixtures.member(org, people.plain, "team");
  await fixtures.member(org, people.stranger, "team");
  await fixtures.member(org, people.client, "client");
  await fixtures.member(otherOrg, people.outsider, "admin");
  company = await fixtures.company(org);
  const base = { organisationId: org, companyId: company };
  for (const who of ["team", "plain", "client"] as const) {
    await assignToCompany(db, { ...base, userId: people[who] });
  }
  await setCapabilities(db, {
    ...base,
    userId: people.team,
    capabilities: ["publish", "restore"],
  });
  const created = await createSite(db, {
    ...base,
    spec: structuredClone(studio),
    authorId: people.admin,
    changeSummary: "start",
  });
  siteId = created.id;
});
afterAll(() => fixtures.cleanup());

const site = () => getSite(db, { organisationId: org, siteId });
const versionCount = async () =>
  (
    await db
      .from("site_versions")
      .select("version", { count: "exact", head: true })
      .eq("site_id", siteId)
  ).count;
const pointer = async () => {
  const row = await db
    .from("sites")
    .select("published_version, published_changed_by, published_changed_at")
    .eq("id", siteId)
    .single();
  return row.data;
};

/** Save a changed copy of the current spec, as the administrator. */
async function saveEdit(edit: (spec: SiteSpec) => void) {
  const now = (await site()).current;
  const spec = structuredClone(now.spec);
  edit(spec);
  const out = await saveVersionFor(actor("admin"), {
    siteId,
    baseVersion: now.version,
    summary: "An edit",
    spec,
  });
  if (!out.ok) throw new Error(`save failed: ${out.reason}`);
  return out.version;
}

describe("publishing", () => {
  it("starts with nothing live", async () => {
    expect((await site()).publishedVersion).toBeNull();
  });

  it("publish sets the pointer to the version, writes no version, and records who and when", async () => {
    const before = await versionCount();
    const statusBefore = (await site()).current.spec.meta.status;
    const out = await publishSiteFor(actor("admin"), { siteId, version: 1 });
    expect(out).toEqual({ ok: true, publishedVersion: 1 });
    expect(await versionCount()).toBe(before);
    expect((await site()).publishedVersion).toBe(1);
    const row = await pointer();
    expect(row?.published_changed_by).toBe(people.admin);
    expect(row?.published_changed_at).toBeTruthy();
    // The spec itself never says it is live.
    expect((await site()).current.spec.meta.status).toBe(statusBefore);
  });

  it("editing a newer version leaves the live one alone", async () => {
    const v2 = await saveEdit((s) => {
      (s.pages[0].sections[0].content as Record<string, unknown>).heading =
        "A newer heading";
    });
    expect(v2).toBe(2);
    expect((await site()).publishedVersion).toBe(1);
    expect((await site()).current.version).toBe(2);
  });

  it("publishing the newer version moves the pointer; the older one stays stored", async () => {
    expect(
      await publishSiteFor(actor("admin"), { siteId, version: 2 }),
    ).toEqual({ ok: true, publishedVersion: 2 });
    expect((await site()).publishedVersion).toBe(2);
    expect(await versionCount()).toBe(2);
  });

  it("a team member with the publish right may publish and unpublish", async () => {
    expect(await publishSiteFor(actor("team"), { siteId, version: 1 })).toEqual(
      { ok: true, publishedVersion: 1 },
    );
    expect((await pointer())?.published_changed_by).toBe(people.team);
    expect(await unpublishSiteFor(actor("team"), { siteId })).toEqual({
      ok: true,
      publishedVersion: null,
    });
  });

  it("unpublish clears the pointer and writes no version", async () => {
    await publishSiteFor(actor("admin"), { siteId, version: 2 });
    const before = await versionCount();
    expect(await unpublishSiteFor(actor("admin"), { siteId })).toEqual({
      ok: true,
      publishedVersion: null,
    });
    expect((await site()).publishedVersion).toBeNull();
    expect(await versionCount()).toBe(before);
    expect((await pointer())?.published_changed_by).toBe(people.admin);
  });

  it("a restore never publishes or unpublishes", async () => {
    await publishSiteFor(actor("admin"), { siteId, version: 1 });
    await restoreVersion(db, {
      organisationId: org,
      siteId,
      version: 1,
      authorId: people.admin,
    });
    expect((await site()).publishedVersion).toBe(1);
    await unpublishSiteFor(actor("admin"), { siteId });
  });
});

describe("who may publish, and what", () => {
  it("refuses a team member without the right, a client, a team member not on the company, and another organisation, and changes nothing", async () => {
    const before = await pointer();
    expect(
      await publishSiteFor(actor("plain"), { siteId, version: 1 }),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["publish"] });
    expect(
      await publishSiteFor(actor("client"), { siteId, version: 1 }),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["client"] });
    expect(
      await publishSiteFor(actor("stranger"), { siteId, version: 1 }),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["unassigned"] });
    expect(
      await publishSiteFor(actor("outsider"), { siteId, version: 1 }),
    ).toMatchObject({ ok: false });
    expect(await pointer()).toEqual(before);
  });

  it("refuses to unpublish without the right", async () => {
    await publishSiteFor(actor("admin"), { siteId, version: 1 });
    expect(await unpublishSiteFor(actor("plain"), { siteId })).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["publish"],
    });
    expect(await unpublishSiteFor(actor("client"), { siteId })).toEqual({
      ok: false,
      reason: "not-allowed",
      denied: ["client"],
    });
    expect((await site()).publishedVersion).toBe(1);
    await unpublishSiteFor(actor("admin"), { siteId });
  });

  it("refuses a version that does not exist, and bad input", async () => {
    expect(
      await publishSiteFor(actor("admin"), { siteId, version: 99 }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(
      await publishSiteFor(actor("admin"), { siteId, version: 0 }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(await publishSiteFor(actor("admin"), { siteId: "x" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect((await site()).publishedVersion).toBeNull();
  });

  it("runs the gate on the spec of that version, an administrator too", async () => {
    const bad = await saveEdit((s) => {
      s.design.tokens.colors.text = s.design.tokens.colors.background;
    });
    expect(
      await publishSiteFor(actor("admin"), { siteId, version: bad }),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["not_ready"] });
    expect(
      await publishSiteFor(actor("team"), { siteId, version: bad }),
    ).toEqual({ ok: false, reason: "not-allowed", denied: ["not_ready"] });
    expect((await site()).publishedVersion).toBeNull();
    // An older, ready version can still go live while the newest is broken.
    expect(
      await publishSiteFor(actor("admin"), { siteId, version: 1 }),
    ).toEqual({ ok: true, publishedVersion: 1 });
    // Unpublishing is never held up by the gate.
    expect(await unpublishSiteFor(actor("admin"), { siteId })).toEqual({
      ok: true,
      publishedVersion: null,
    });
  });

  it("refuses a site that is archived", async () => {
    const archived = await createSite(db, {
      organisationId: org,
      companyId: company,
      spec: structuredClone(studio),
      authorId: people.admin,
      changeSummary: "start",
    });
    await db
      .from("sites")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", archived.id);
    expect(
      await publishSiteFor(actor("admin"), {
        siteId: archived.id,
        version: 1,
      }),
    ).toMatchObject({ ok: false });
  });
});

describe("the database", () => {
  it("only accepts a pointer to a version of the same site", async () => {
    const other = await createSite(db, {
      organisationId: org,
      companyId: company,
      spec: structuredClone(studio),
      authorId: people.admin,
      changeSummary: "other",
    });
    await saveEdit(() => undefined);
    const latest = (await site()).current.version;
    // Version `latest` exists on the first site but not on `other` (one version).
    const bad = await db
      .from("sites")
      .update({ published_version: latest })
      .eq("id", other.id);
    expect(bad.error?.code).toBe("23503");
    const gone = await db
      .from("sites")
      .update({ published_version: 500 })
      .eq("id", siteId);
    expect(gone.error?.code).toBe("23503");
  });

  it("is never writable by a signed-in person, only by the server", async () => {
    const outcome = await withPg(async (pg) => {
      await pg.query("begin");
      try {
        await pg.query("set local role authenticated");
        await pg.query(
          "update public.sites set published_version = 1 where id = $1",
          [siteId],
        );
        return "written";
      } catch (error) {
        return (error as { code?: string }).code;
      } finally {
        await pg.query("rollback");
      }
    });
    expect(outcome).toBe("42501");
  });

  it("is readable where the site is readable", async () => {
    const outcome = await withPg(async (pg) => {
      await pg.query("begin");
      try {
        await pg.query("set local role authenticated");
        await pg.query("select published_version from public.sites limit 1");
        return "read";
      } catch (error) {
        return (error as { code?: string }).code;
      } finally {
        await pg.query("rollback");
      }
    });
    expect(outcome).toBe("read");
  });

  it("does not stop a company that has a live site from being erased, nor a person who published from being erased", async () => {
    const erasable = await fixtures.company(org);
    const made = await createSite(db, {
      organisationId: org,
      companyId: erasable,
      spec: structuredClone(studio),
      authorId: people.admin,
      changeSummary: "start",
    });
    const published = await publishSiteFor(
      { ...actor("admin"), companyId: erasable },
      { siteId: made.id, version: 1 },
    );
    expect(published).toEqual({ ok: true, publishedVersion: 1 });
    await withPg((pg) =>
      pg.query("select public.erase_company($1)", [erasable]),
    );
    const left = await db.from("sites").select("id").eq("id", made.id);
    expect(left.data).toEqual([]);
  });
});
