import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assignToCompany } from "@/crm/access";
import { submitClientAnswers } from "@/crm/client-questionnaire";
import type { GenerationActor } from "@/crm/generation/actor";
import {
  CLIENT_LOGO_MAX_BYTES,
  clientLogoPrefix,
  prepareClientLogo,
  verifyClientLogo,
} from "@/crm/media/client-logo";
import { MEDIA_BUCKET, publicUrl } from "@/crm/media/paths";
import { createSite } from "@/crm/site-repository";
import { siteSpecSchema } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  serviceClient,
  serviceDb,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// X.32: a client uploads a logo in the questionnaire. The server signs the
// address only for a person on the company, picks the name itself, allows
// three attempts, reads the stored file back (type, size, extension) and
// again when the answers are sent. Real database and storage.

const fixtures = new SiteFixtures();
const db = serviceDb();
const bucket = () => serviceClient().storage.from(MEDIA_BUCKET);
const API = supabaseConfig().apiUrl;
const bakery: Record<string, unknown> = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
    "utf8",
  ),
);

let org: string, otherOrg: string;
let company: string, otherCompany: string, doneCompany: string;
let client: string, otherClient: string, team: string, unassigned: string;
let admin: string, outsider: string;
const written: string[] = [];

const PNG_HEAD = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13];
const png = (size = 64) =>
  new Blob([Uint8Array.from([...PNG_HEAD, ...new Array(size - 12).fill(0)])], {
    type: "image/png",
  });
const page = new Blob(["<html><script>alert(1)</script></html>"], {
  type: "image/png",
});

const actor = (
  authorId: string,
  organisationId = org,
  companyId = company,
): GenerationActor => ({ db, organisationId, companyId, authorId });

const file = (type = "image/png", size = 64, name = "My Logo.png") => ({
  name,
  size,
  type,
});
const request = (...files: ReturnType<typeof file>[]) => ({
  kind: "image",
  files: files.length ? files : [file()],
});

function prepare(who: string, companyId = company, body: unknown = request()) {
  return prepareClientLogo(actor(who), { companyId }, body, API);
}

async function put(path: string, body: Blob): Promise<string> {
  const { error } = await bucket().upload(path, body, {
    contentType: body.type,
  });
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
async function clearLogos(companyId = company) {
  const prefix = clientLogoPrefix(org, companyId)!;
  const { data } = await withPg((pg) =>
    pg.query(
      "select name from storage.objects where bucket_id = 'media' and name like $1",
      [`${prefix}%`],
    ),
  ).then((r) => ({ data: r.rows as { name: string }[] }));
  if (data.length) await bucket().remove(data.map((row) => row.name));
}

beforeAll(async () => {
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  [admin, client, otherClient, team, unassigned, outsider] = [
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
    await fixtures.author(),
  ];
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, client, "client");
  await fixtures.member(org, otherClient, "client");
  await fixtures.member(org, team, "team");
  await fixtures.member(org, unassigned, "team");
  await fixtures.member(otherOrg, outsider, "admin");
  company = await fixtures.company(org);
  otherCompany = await fixtures.company(org);
  doneCompany = await fixtures.company(org);
  for (const [userId, companyId] of [
    [client, company],
    [client, doneCompany],
    [team, company],
    [otherClient, otherCompany],
  ] as const) {
    await assignToCompany(db, { organisationId: org, companyId, userId });
  }
  await createSite(db, {
    organisationId: org,
    companyId: doneCompany,
    authorId: admin,
    spec: siteSpecSchema.parse(validSpec()),
  });
}, 60_000);

afterAll(async () => {
  await clearLogos();
  if (written.length) await bucket().remove(written);
  await fixtures.cleanup();
}, 60_000);

describe("prepareClientLogo", () => {
  it("signs a logo and its icon under the company's client-logo folder", async () => {
    const outcome = await prepare(
      client,
      company,
      request(file("image/jpeg", 100, "x.jpg"), file("image/png", 50, "i.png")),
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const prefix = clientLogoPrefix(org, company)!;
    expect(outcome.limitBytes).toBe(CLIENT_LOGO_MAX_BYTES);
    expect(outcome.uploads.map((u) => u.path)).toEqual([
      `${prefix}1/logo.jpg`,
      `${prefix}1/icon.png`,
    ]);
    expect(outcome.uploads[0]!.publicUrl).toBe(
      publicUrl(API, outcome.uploads[0]!.path),
    );
  });

  it("lets a team member on the company use it too", async () => {
    expect((await prepare(team)).ok).toBe(true);
  });

  it.each([
    ["a client of another company", () => prepare(otherClient)],
    ["a team member not on the company", () => prepare(unassigned)],
    ["a person of another organisation", () => prepare(outsider)],
    ["a company that does not exist", () => prepare(client, randomUUID())],
    ["another company's id", () => prepare(client, otherCompany)],
    [
      "a company that already sent its answers",
      () => prepare(client, doneCompany),
    ],
  ])("refuses %s and signs nothing", async (_label, run) => {
    const from = vi.spyOn(db.storage, "from");
    try {
      expect(await run()).toEqual({ ok: false, reason: "failed" });
      expect(from).not.toHaveBeenCalled();
    } finally {
      from.mockRestore();
    }
  });

  it.each([
    ["a GIF", file("image/gif")],
    ["an SVG", file("image/svg+xml", 64, "x.svg")],
    ["a PDF", file("application/pdf", 64, "x.pdf")],
    ["a video", file("video/mp4", 64, "x.mp4")],
  ])("refuses %s", async (_label, f) => {
    expect(await prepare(client, company, request(f))).toMatchObject({
      ok: false,
      reason: "type",
    });
  });

  it("refuses a file over 2 MB and accepts exactly 2 MB", async () => {
    expect(
      await prepare(
        client,
        company,
        request(file("image/png", CLIENT_LOGO_MAX_BYTES + 1)),
      ),
    ).toMatchObject({
      ok: false,
      reason: "too-large",
      limitBytes: CLIENT_LOGO_MAX_BYTES,
    });
    expect(
      (
        await prepare(
          client,
          company,
          request(file("image/png", CLIENT_LOGO_MAX_BYTES)),
        )
      ).ok,
    ).toBe(true);
  });

  it("refuses an empty file, three files, a non-PNG icon and other kinds", async () => {
    expect(
      await prepare(client, company, request(file("image/png", 0))),
    ).toMatchObject({
      ok: false,
      reason: "empty",
    });
    expect(
      await prepare(client, company, request(file(), file(), file())),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      await prepare(client, company, request(file(), file("image/jpeg"))),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      await prepare(client, company, { kind: "video", files: [file()] }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(await prepare(client, company, { nope: 1 })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("allows three stored logos and refuses a fourth", async () => {
    await clearLogos();
    const prefix = clientLogoPrefix(org, company)!;
    for (const slot of [1, 2, 3]) {
      const outcome = await prepare(client);
      expect(outcome).toMatchObject({ ok: true });
      if (!outcome.ok) return;
      expect(outcome.uploads[0]!.path).toBe(`${prefix}${slot}/logo.png`);
      await put(outcome.uploads[0]!.path, png());
    }
    expect(await prepare(client)).toMatchObject({ ok: false, reason: "limit" });
    // Another company is not counted.
    expect((await prepare(otherClient, otherCompany)).ok).toBe(true);
  });

  it("frees a slot when its file was removed", async () => {
    const prefix = clientLogoPrefix(org, company)!;
    await bucket().remove([`${prefix}2/logo.png`]);
    const outcome = await prepare(client);
    expect(outcome.ok && outcome.uploads[0]!.path).toBe(`${prefix}2/logo.png`);
  });
});

describe("verifyClientLogo", () => {
  const slot = (n: number, name: string, c = company, o = org) =>
    `${clientLogoPrefix(o, c)}${n}/${name}`;
  const verify = (who: string, paths: string[], companyId = company) =>
    verifyClientLogo(actor(who), { companyId }, { paths });

  it("keeps a real picture", async () => {
    await clearLogos();
    const p = await put(slot(1, "logo.png"), png());
    expect(await verify(client, [p])).toEqual({ ok: true });
    expect(await exists(p)).toBe(true);
  });

  it("refuses and removes a page stored as a picture", async () => {
    const p = await put(slot(2, "logo.png"), page);
    expect(await verify(client, [p])).toMatchObject({
      ok: false,
      reason: "content",
    });
    expect(await exists(p)).toBe(false);
  });

  it("refuses and removes a file over 2 MB, even when the organisation allows more", async () => {
    const p = await put(slot(2, "logo.png"), png(CLIENT_LOGO_MAX_BYTES + 1));
    expect(await verify(client, [p])).toMatchObject({
      ok: false,
      reason: "too-large",
      limitBytes: CLIENT_LOGO_MAX_BYTES,
    });
    expect(await exists(p)).toBe(false);
  });

  it("refuses a name outside the client-logo folder", async () => {
    const outside = `org/${org}/company/${company}/${randomUUID()}/x.png`;
    await put(outside, png());
    expect(await verify(client, [outside])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await exists(outside)).toBe(true);
  });

  it("refuses another company's logo and removes nothing", async () => {
    const theirs = await put(slot(1, "logo.png", otherCompany), png());
    expect(await verify(client, [theirs])).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await verify(client, [theirs], otherCompany)).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(await exists(theirs)).toBe(true);
  });

  it("refuses a person who is not on the company, and removes nothing", async () => {
    const p = await put(slot(3, "logo.png"), page);
    expect(await verify(otherClient, [p])).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(await exists(p)).toBe(true);
    await bucket().remove([p]);
  });

  it("says failed for a file that was never sent", async () => {
    expect(await verify(client, [slot(3, "logo.png")])).toMatchObject({
      ok: false,
      reason: "failed",
    });
  });
});

describe("the answers are checked again when they are sent", () => {
  const submitActor = (who: string) => ({
    db,
    organisationId: org,
    authorId: who,
    mediaApiUrl: API,
  });
  const send = (who: string, companyId: string, logo: unknown) =>
    submitClientAnswers(submitActor(who), {
      companyId,
      answers: { ...bakery, brand: { ...(bakery.brand as object), logo } },
    });
  const logoFor = (path: string, icon?: string) => ({
    url: publicUrl(API, path),
    width: 10,
    height: 10,
    ...(icon
      ? { icon: { url: publicUrl(API, icon), width: 192, height: 192 } }
      : {}),
  });
  const slot = (n: number, name: string, c = company) =>
    `${clientLogoPrefix(org, c)}${n}/${name}`;

  it("refuses a logo that is any other address, and a stored file of another company", async () => {
    await clearLogos();
    await clearLogos(otherCompany);
    const theirs = await put(slot(1, "logo.png", otherCompany), png());
    for (const logo of [
      { url: "https://evil.example/x.png", width: 10, height: 10 },
      logoFor(theirs),
      logoFor(`org/${org}/company/${company}/${randomUUID()}/x.png`),
    ]) {
      expect(await send(client, company, logo)).toEqual({
        ok: false,
        code: "logo_rejected",
      });
    }
    expect(await exists(theirs)).toBe(true);
  });

  it("refuses and removes a logo whose stored file is not a picture", async () => {
    const p = await put(slot(1, "logo.png"), page);
    expect(await send(client, company, logoFor(p))).toEqual({
      ok: false,
      code: "logo_rejected",
    });
    expect(await exists(p)).toBe(false);
  });

  it("refuses a logo whose icon is not a picture, and removes both", async () => {
    const logo = await put(slot(1, "logo.png"), png());
    const icon = await put(slot(1, "icon.png"), page);
    expect(await send(client, company, logoFor(logo, icon))).toMatchObject({
      ok: false,
      code: "logo_rejected",
    });
    expect(await exists(logo)).toBe(false);
    expect(await exists(icon)).toBe(false);
  });

  it("saves the answers with a logo that reads back well", async () => {
    const logo = await put(slot(1, "logo.png"), png());
    const icon = await put(slot(1, "icon.png"), png());
    const out = await send(client, company, logoFor(logo, icon));
    expect(out).toMatchObject({ ok: true });
  });

  it("leaves a team member's own upload alone (the media library's)", async () => {
    const theirs = `org/${org}/company/${otherCompany}/${randomUUID()}/x.png`;
    const out = await send(admin, otherCompany, logoFor(theirs));
    expect(out).toMatchObject({ ok: true });
  });
});
