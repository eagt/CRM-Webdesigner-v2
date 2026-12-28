import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany } from "@/crm/access";
import { MEDIA_BUCKET } from "@/crm/media/paths";
import { verifyUploads } from "@/crm/media/verify";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, serviceClient, withPg } from "../helpers/supabase";

// X.3i: what a signed address cannot check. The browser sends the bytes
// straight to storage, so the server reads the stored file afterwards: its
// first bytes must be what its type says, and its size under the
// organisation's limit. A file that fails is removed.

const fixtures = new SiteFixtures();
const db = serviceDb();
const bucket = () => serviceClient().storage.from(MEDIA_BUCKET);
let org: string, company: string, otherCompany: string, otherOrg: string;
let admin: string, team: string, unassigned: string, client: string;

const PNG_HEAD = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13];
const png = (size = 64) =>
  new Blob([Uint8Array.from([...PNG_HEAD, ...new Array(size - 12).fill(0)])], {
    type: "image/png",
  });
const html = new Blob(["<html><script>alert(1)</script></html>"], {
  type: "image/png",
});
const vtt = new Blob(["WEBVTT\n\n00:00.000 --> 00:01.000\nHi"], {
  type: "text/vtt",
});

const actor = (
  authorId: string,
  organisationId = org,
  companyId = company,
) => ({
  db,
  organisationId,
  companyId,
  authorId,
});
const path = (file: string, c = company, o = org) =>
  `org/${o}/company/${c}/${randomUUID()}/${file}`;
const written: string[] = [];
async function put(p: string, body: Blob): Promise<string> {
  const { error } = await bucket().upload(p, body, { contentType: body.type });
  if (error) throw error;
  written.push(p);
  return p;
}
async function exists(p: string): Promise<boolean> {
  return withPg(async (pg) => {
    const { rowCount } = await pg.query(
      "select 1 from storage.objects where bucket_id = 'media' and name = $1",
      [p],
    );
    return rowCount === 1;
  });
}
const verify = (who: string, paths: string[], target: unknown = null) =>
  verifyUploads(actor(who), target, { paths });

beforeAll(async () => {
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.limits(org, { maxUploadMb: 1 });
  [admin, team, unassigned, client] = [
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
  ];
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, unassigned, "team");
  await fixtures.member(org, client, "client");
  company = await fixtures.company(org);
  otherCompany = await fixtures.company(org);
  await assignToCompany(db, {
    organisationId: org,
    companyId: company,
    userId: team,
  });
  await assignToCompany(db, {
    organisationId: org,
    companyId: company,
    userId: client,
  });
}, 60_000);

afterAll(async () => {
  if (written.length) await bucket().remove(written);
  await fixtures.cleanup();
}, 60_000);

describe("verifyUploads", () => {
  it("keeps a file whose content is what its type says", async () => {
    const good = await put(path("ok.png"), png());
    expect(await verify(team, [good])).toEqual({ ok: true });
    expect(await exists(good)).toBe(true);
  });

  it("keeps a caption file", async () => {
    const good = await put(path("ok.vtt"), vtt);
    expect(await verify(admin, [good])).toEqual({ ok: true });
  });

  it("refuses and removes a page stored as an image", async () => {
    const bad = await put(path("evil.png"), html);
    expect(await verify(team, [bad])).toEqual({
      ok: false,
      reason: "content",
      file: 0,
    });
    expect(await exists(bad)).toBe(false);
  });

  it("refuses and removes a file over the organisation's limit (1 MB here)", async () => {
    const big = await put(path("big.png"), png(1024 * 1024 + 1));
    expect(await verify(team, [big])).toMatchObject({
      ok: false,
      reason: "too-large",
      file: 0,
    });
    expect(await exists(big)).toBe(false);
  });

  it("keeps a file exactly at the limit", async () => {
    const edge = await put(path("edge.png"), png(1024 * 1024));
    expect(await verify(team, [edge])).toEqual({ ok: true });
  });

  it("removes the whole batch when one file fails", async () => {
    const good = await put(path("one.png"), png());
    const bad = await put(path("two.png"), html);
    expect(await verify(team, [good, bad])).toMatchObject({
      ok: false,
      reason: "content",
      file: 1,
    });
    expect(await exists(good)).toBe(false);
    expect(await exists(bad)).toBe(false);
  });

  it("refuses a path that is not in the person's company, and removes nothing", async () => {
    const theirs = await put(path("theirs.png", otherCompany), html);
    expect(await verify(team, [theirs])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await exists(theirs)).toBe(true);
    const foreign = await put(path("foreign.png", company, otherOrg), html);
    expect(await verify(admin, [foreign])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await exists(foreign)).toBe(true);
  });

  it("refuses a name that climbs out of the company", async () => {
    expect(
      await verify(team, [`org/${org}/company/${company}/../x/a.png`]),
    ).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a team member not on the company and a client, and removes nothing", async () => {
    const bad = await put(path("bad.png"), html);
    expect(await verify(unassigned, [bad])).toMatchObject({
      ok: false,
      reason: "failed",
    });
    expect(await verify(client, [bad])).toMatchObject({
      ok: false,
      reason: "failed",
    });
    expect(await exists(bad)).toBe(true);
  });

  it("says failed for a file that was never sent", async () => {
    expect(await verify(team, [path("never.png")])).toMatchObject({
      ok: false,
      reason: "failed",
    });
  });

  it("refuses a malformed request", async () => {
    for (const request of [
      {},
      { paths: [] },
      { paths: [1] },
      { paths: ["a"], x: 1 },
      { paths: new Array(5).fill("a") },
    ]) {
      expect(await verifyUploads(actor(team), null, request)).toMatchObject({
        ok: false,
        reason: "invalid",
      });
    }
  });
});
