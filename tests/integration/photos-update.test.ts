import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany } from "@/crm/access";
import { clientPhotoPrefix } from "@/crm/media/client-photo";
import { runGeneration, type GenerationDeps } from "@/crm/generation/run";
import type { GenerationOutcome } from "@/crm/generation/types";
import { MEDIA_BUCKET, publicUrl } from "@/crm/media/paths";
import { saveQuestionnaireAnswers } from "@/crm/questionnaire-repository";
import { getSite, listVersions, saveSite } from "@/crm/site-repository";
import { PROOF_GALLERY_ID, type ProofPhoto, type SiteSpec } from "@/spec";
import { bakery, edited, noSleep } from "../ai/helpers";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  serviceClient,
  serviceDb,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";

// P3.25c: Update Photos. A changed photo list in the answers reaches the
// gallery of a stored site, with no AI and no billing, in one new version. Only
// references change: a stored file is never removed, and a client can never
// remove or overwrite one. Real database and storage, every role, and another
// organisation.

const fixtures = new SiteFixtures();
const db = serviceDb();
const bucket = () => serviceClient().storage.from(MEDIA_BUCKET);
const API = supabaseConfig().apiUrl;
const NOW = new Date("2027-01-01T10:00:00.000Z");

let org: string, otherOrg: string;
let company: string;
let admin: string, team: string, unassigned: string, client: string;
let outsider: string;
let accountId = "";
const written: string[] = [];

const PNG = Uint8Array.from([
  137,
  80,
  78,
  71,
  13,
  10,
  26,
  10,
  0,
  0,
  0,
  13,
  ...new Array(52).fill(0),
]);
const slot = (n: number) => `${clientPhotoPrefix(org, company)}${n}/photo.png`;
async function put(path: string): Promise<string> {
  const { error } = await bucket().upload(
    path,
    new Blob([PNG], { type: "image/png" }),
    {
      contentType: "image/png",
    },
  );
  if (error) throw error;
  written.push(path);
  return path;
}
async function exists(path: string): Promise<boolean> {
  return withPg(async (pg) => {
    const { rowCount } = await pg.query(
      "select 1 from storage.objects where bucket_id = 'media' and name = $1",
      [path],
    );
    return rowCount === 1;
  });
}
const photo = (path: string, alt: string): ProofPhoto => ({
  url: publicUrl(API, path),
  width: 10,
  height: 10,
  alt,
});
const withPhotos = (photos: ProofPhoto[] | undefined) =>
  edited(bakery(), (a) => {
    if (photos) a.proof = { photos };
  });

const deps = (
  who: string,
  organisationId = org,
  ai = false,
): GenerationDeps => ({
  actor: { db, organisationId, companyId: company, authorId: who },
  ai: ai
    ? {
        client: createMockClaude([loadClaudeFixture("site-content-bakery")]),
      }
    : null,
  now: NOW,
  sleep: noSleep,
});
async function ok(
  outcome: Promise<GenerationOutcome>,
): Promise<Extract<GenerationOutcome, { ok: true }>> {
  const result = await outcome;
  if (!result.ok) throw new Error(`Expected success, got ${result.code}`);
  return result;
}
const current = async (siteId: string) =>
  (await getSite(db, { organisationId: org, siteId })).current;
const galleryOf = (spec: SiteSpec) => {
  const gallery = spec.galleries.find((g) => g.id === PROOF_GALLERY_ID);
  return (gallery?.items ?? []).map(({ mediaId }) => {
    const item = spec.mediaLibrary.find((m) => m.id === mediaId);
    return item?.kind === "image"
      ? { url: item.url, alt: item.alt }
      : undefined;
  });
};

/** A written site (its photos in the gallery), then the answers edited. */
async function siteWithPhotos(
  first: ProofPhoto[] | undefined,
  next: ProofPhoto[] | undefined,
) {
  const made = await ok(
    runGeneration(deps(admin, org, true), {
      kind: "create",
      answers: withPhotos(first),
    }),
  );
  const saved = await saveQuestionnaireAnswers(db, {
    organisationId: org,
    siteId: made.site.siteId,
    baseVersion: made.site.version,
    authorId: admin,
    answers: withPhotos(next),
  });
  return { siteId: made.site.siteId, version: saved.version };
}

beforeAll(async () => {
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  [admin, team, unassigned, client, outsider] = [
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
  ];
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, unassigned, "team");
  await fixtures.member(org, client, "client");
  await fixtures.member(otherOrg, outsider, "admin");
  company = await fixtures.company(org);
  for (const userId of [team, client]) {
    await assignToCompany(db, {
      organisationId: org,
      companyId: company,
      userId,
    });
  }
}, 60_000);

afterAll(async () => {
  if (written.length) await bucket().remove(written);
  await fixtures.cleanup();
  if (accountId) {
    const gone = await serviceClient().auth.admin.deleteUser(accountId);
    if (gone.error) throw gone.error;
  }
}, 60_000);

describe("Update Photos: no AI, only the gallery", () => {
  it("adds, re-describes and re-orders photos in one new version, without the AI, and stored files stay", async () => {
    const one = photo(await put(slot(1)), "The shop front");
    const two = photo(await put(slot(2)), "Loaves on a rack");
    const three = photo(await put(slot(3)), "The baker at work");
    const site = await siteWithPhotos(
      [one, two],
      [{ ...two, alt: "Fresh loaves on a rack" }, one, three],
    );
    const before = await current(site.siteId);
    const out = await ok(
      runGeneration(deps(admin), {
        kind: "photos",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    expect(out.did).toBe("photos");
    expect(out.usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
    const after = await current(site.siteId);
    expect(after.version).toBe(site.version + 1);
    expect(galleryOf(after.spec)).toEqual([
      { url: two.url, alt: "Fresh loaves on a rack" },
      { url: one.url, alt: "The shop front" },
      { url: three.url, alt: "The baker at work" },
    ]);
    const versions = await listVersions(db, {
      organisationId: org,
      siteId: site.siteId,
    });
    expect(versions.map((v) => v.changeSummary)).toContain(
      "Updated the photos",
    );
    // Only the gallery, its pictures and the record changed.
    expect(after.spec.pages.map((p) => p.sections.map((s) => s.id))).toEqual(
      before.spec.pages.map((p) => p.sections.map((s) => s.id)),
    );
    for (const p of [one, two, three]) {
      expect(await exists(p.url.split(`/${MEDIA_BUCKET}/`)[1]!)).toBe(true);
    }
  });

  it("a photo taken out leaves the gallery and the media library, and the stored file stays", async () => {
    const one = photo(await put(slot(4)), "The shop front");
    const two = photo(await put(slot(5)), "Loaves on a rack");
    const site = await siteWithPhotos([one, two], undefined);
    await ok(
      runGeneration(deps(admin), {
        kind: "photos",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    const after = (await current(site.siteId)).spec;
    expect(galleryOf(after)).toEqual([]);
    expect(
      after.pages.flatMap((p) => p.sections).some((s) => s.type === "gallery"),
    ).toBe(false);
    expect(await exists(slot(4))).toBe(true);
    expect(await exists(slot(5))).toBe(true);
  });

  it("says so and saves nothing when the gallery already matches", async () => {
    const one = photo(await put(slot(6)), "The shop front");
    const made = await ok(
      runGeneration(deps(admin, org, true), {
        kind: "create",
        answers: withPhotos([one]),
      }),
    );
    const out = await ok(
      runGeneration(deps(admin), {
        kind: "photos",
        siteId: made.site.siteId,
        baseVersion: made.site.version,
      }),
    );
    expect(out.warnings.join(" ")).toMatch(/already match/i);
    expect((await current(made.site.siteId)).version).toBe(made.site.version);
  });

  it("keeps a gallery the team changed by hand and says so", async () => {
    const one = photo(await put(slot(7)), "The shop front");
    const two = photo(await put(slot(8)), "Loaves on a rack");
    const three = photo(await put(slot(9)), "The baker at work");
    const site = await siteWithPhotos([one, two], [one, two, three]);
    const { spec } = await current(site.siteId);
    const gallery = spec.galleries.find((g) => g.id === PROOF_GALLERY_ID)!;
    const byHand: SiteSpec = {
      ...spec,
      galleries: spec.galleries.map((g) =>
        g.id === PROOF_GALLERY_ID
          ? { ...gallery, items: [...gallery.items].reverse() }
          : g,
      ),
    };
    const saved = await saveSite(db, {
      organisationId: org,
      siteId: site.siteId,
      baseVersion: site.version,
      authorId: admin,
      spec: byHand,
      changeSummary: "By hand",
    });
    const out = await ok(
      runGeneration(deps(admin), {
        kind: "photos",
        siteId: site.siteId,
        baseVersion: saved.version,
      }),
    );
    expect(out.warnings.join(" ")).toMatch(/changed by your team/i);
    expect(galleryOf((await current(site.siteId)).spec)).toEqual([
      { url: two.url, alt: two.alt },
      { url: one.url, alt: one.alt },
    ]);
  });

  it("a whole-site write does not lose the gallery, and Update Photos still follows the answers afterwards", async () => {
    const one = photo(await put(slot(10)), "The shop front");
    const two = photo(await put(slot(11)), "Loaves on a rack");
    const site = await siteWithPhotos([one], [one, two]);
    const rewritten = await ok(
      runGeneration(deps(admin, org, true), {
        kind: "all",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    const out = await ok(
      runGeneration(deps(admin), {
        kind: "photos",
        siteId: site.siteId,
        baseVersion: rewritten.site.version,
      }),
    );
    expect(out.warnings.join(" ")).not.toMatch(/changed by your team/i);
    expect(galleryOf((await current(site.siteId)).spec)).toEqual([
      { url: one.url, alt: one.alt },
      { url: two.url, alt: two.alt },
    ]);
  });
});

describe("who may run Update Photos", () => {
  it("an administrator and a team member on the company may; an unassigned team member, a client and another organisation may not", async () => {
    const one = photo(await put(slot(12)), "The shop front");
    const two = photo(await put(slot(13)), "Loaves on a rack");
    const site = await siteWithPhotos([one], [one, two]);
    const request = (version: number) => ({
      kind: "photos" as const,
      siteId: site.siteId,
      baseVersion: version,
    });

    for (const who of [unassigned, client]) {
      expect(await runGeneration(deps(who), request(site.version))).toEqual({
        ok: false,
        code: "not_allowed",
      });
    }
    const foreign = await runGeneration(
      deps(outsider, otherOrg),
      request(site.version),
    );
    expect(foreign.ok).toBe(false);
    // Nothing changed for any of them.
    expect((await current(site.siteId)).version).toBe(site.version);

    expect((await runGeneration(deps(team), request(site.version))).ok).toBe(
      true,
    );
    const next = await current(site.siteId);
    expect(next.version).toBe(site.version + 1);
    // The administrator finds it already matching (nothing more to save).
    const again = await ok(runGeneration(deps(admin), request(next.version)));
    expect(again.warnings.join(" ")).toMatch(/already match/i);
  });

  it("is refused for a stale version", async () => {
    const one = photo(await put(slot(14)), "The shop front");
    const site = await siteWithPhotos([one], [one]);
    expect(
      await runGeneration(deps(admin), {
        kind: "photos",
        siteId: site.siteId,
        baseVersion: site.version - 1,
      }),
    ).toMatchObject({ ok: false, code: "conflict" });
  });
});

describe("a client can never delete a stored photo, before or after Update Photos", () => {
  let session: SupabaseClient;
  beforeAll(async () => {
    const email = `p3-25c-${randomUUID()}@example.test`;
    const password = `pw-${randomUUID()}`;
    const made = await serviceClient().auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (made.error) throw made.error;
    accountId = made.data.user.id;
    await fixtures.member(org, accountId, "client");
    await assignToCompany(db, {
      organisationId: org,
      companyId: company,
      userId: accountId,
    });
    const { apiUrl, publishableKey } = supabaseConfig();
    session = createClient(apiUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await session.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
  }, 30_000);

  it("a photo Update Photos took out of the gallery cannot be removed or overwritten with the client's session", async () => {
    const one = photo(await put(slot(15)), "The shop front");
    const two = photo(await put(slot(16)), "Loaves on a rack");
    const site = await siteWithPhotos([one, two], [one]);
    await ok(
      runGeneration(deps(admin), {
        kind: "photos",
        siteId: site.siteId,
        baseVersion: site.version,
      }),
    );
    const gone = slot(16);
    const removed = await session.storage.from(MEDIA_BUCKET).remove([gone]);
    expect(removed.data ?? []).toHaveLength(0);
    const over = await session.storage
      .from(MEDIA_BUCKET)
      .upload(gone, new Blob(["<html></html>"], { type: "image/png" }), {
        contentType: "image/png",
        upsert: true,
      });
    expect(over.error).not.toBeNull();
    expect(await exists(gone)).toBe(true);
  });
});
