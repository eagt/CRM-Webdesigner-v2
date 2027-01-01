import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assignToCompany } from "@/crm/access";
import { submitClientAnswers } from "@/crm/client-questionnaire";
import type { GenerationActor } from "@/crm/generation/actor";
import {
  CLIENT_PHOTO_MAX_BYTES,
  CLIENT_PHOTO_SLOTS,
  clientPhotoPrefix,
  prepareClientPhoto,
  verifyClientPhoto,
} from "@/crm/media/client-photo";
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

// P3.25b: a client uploads photos in the questionnaire (safeguards of X.32).
// The server signs the address only for a person on the company, picks the
// name itself, allows twelve stored photos, reads the stored file back (type,
// size, extension) and again when the answers are sent. Real database and
// storage.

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
// A real account (with a password) for the client-session tests; removed after
// the fixtures, whose memberships still point at it until then.
let accountId = "";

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

const file = (type = "image/png", size = 64, name = "Shop Front.png") => ({
  name,
  size,
  type,
});
const request = (...files: ReturnType<typeof file>[]) => ({
  kind: "image",
  files: files.length ? files : [file()],
});

function prepare(who: string, companyId = company, body: unknown = request()) {
  return prepareClientPhoto(actor(who), { companyId }, body, API);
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
async function clearPhotos(companyId = company) {
  const prefix = clientPhotoPrefix(org, companyId)!;
  const rows = await withPg((pg) =>
    pg.query(
      "select name from storage.objects where bucket_id = 'media' and name like $1",
      [`${prefix}%`],
    ),
  ).then((r) => r.rows as { name: string }[]);
  if (rows.length) await bucket().remove(rows.map((row) => row.name));
}
const slot = (n: number, c = company, o = org, name = "photo.png") =>
  `${clientPhotoPrefix(o, c)}${n}/${name}`;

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
  await clearPhotos();
  if (written.length) await bucket().remove(written);
  await fixtures.cleanup();
  if (accountId) {
    const gone = await serviceClient().auth.admin.deleteUser(accountId);
    if (gone.error) throw gone.error;
  }
}, 60_000);

describe("prepareClientPhoto", () => {
  it("signs one photo under the company's client-photo folder, and names it itself", async () => {
    await clearPhotos();
    const outcome = await prepare(
      client,
      company,
      request(file("image/jpeg", 100, "../../evil.html")),
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.limitBytes).toBe(CLIENT_PHOTO_MAX_BYTES);
    expect(outcome.uploads.map((u) => u.path)).toEqual([
      slot(1).replace("png", "jpg"),
    ]);
    expect(outcome.uploads[0]!.publicUrl).toBe(
      publicUrl(API, outcome.uploads[0]!.path),
    );
  });

  it("lets an administrator and a team member on the company use it too", async () => {
    expect((await prepare(team)).ok).toBe(true);
    expect((await prepare(admin)).ok).toBe(true);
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

  it("refuses a file over 5 MB and accepts exactly 5 MB", async () => {
    expect(
      await prepare(
        client,
        company,
        request(file("image/png", CLIENT_PHOTO_MAX_BYTES + 1)),
      ),
    ).toMatchObject({
      ok: false,
      reason: "too-large",
      limitBytes: CLIENT_PHOTO_MAX_BYTES,
    });
    expect(
      (
        await prepare(
          client,
          company,
          request(file("image/png", CLIENT_PHOTO_MAX_BYTES)),
        )
      ).ok,
    ).toBe(true);
  });

  it("refuses an empty file, two files, and other kinds of request", async () => {
    expect(
      await prepare(client, company, request(file("image/png", 0))),
    ).toMatchObject({ ok: false, reason: "empty" });
    expect(
      await prepare(client, company, request(file(), file())),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      await prepare(client, company, { kind: "video", files: [file()] }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(await prepare(client, company, { nope: 1 })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("allows twelve stored photos and refuses a thirteenth", async () => {
    await clearPhotos();
    for (let n = 1; n <= CLIENT_PHOTO_SLOTS; n += 1) {
      const outcome = await prepare(client);
      expect(outcome).toMatchObject({ ok: true });
      if (!outcome.ok) return;
      expect(outcome.uploads[0]!.path).toBe(slot(n));
      await put(outcome.uploads[0]!.path, png());
    }
    expect(await prepare(client)).toMatchObject({ ok: false, reason: "limit" });
    // Another company is not counted.
    expect((await prepare(otherClient, otherCompany)).ok).toBe(true);
  });

  it("frees a slot when its file was removed", async () => {
    await bucket().remove([slot(5)]);
    const outcome = await prepare(client);
    expect(outcome.ok && outcome.uploads[0]!.path).toBe(slot(5));
  });

  it("does not count the company's logo folder against the photos", async () => {
    await clearPhotos();
    const logo = `org/${org}/company/${company}/client-logo/1/logo.png`;
    await put(logo, png());
    const outcome = await prepare(client);
    expect(outcome.ok && outcome.uploads[0]!.path).toBe(slot(1));
  });
});

describe("verifyClientPhoto", () => {
  const verify = (who: string, paths: string[], companyId = company) =>
    verifyClientPhoto(actor(who), { companyId }, { paths });

  it("keeps a real picture", async () => {
    await clearPhotos();
    const p = await put(slot(1), png());
    expect(await verify(client, [p])).toEqual({ ok: true });
    expect(await exists(p)).toBe(true);
  });

  it("refuses and removes a page stored as a picture", async () => {
    const p = await put(slot(2), page);
    expect(await verify(client, [p])).toMatchObject({
      ok: false,
      reason: "content",
    });
    expect(await exists(p)).toBe(false);
  });

  it("refuses and removes a file over 5 MB, even when the organisation allows more", async () => {
    const p = await put(slot(2), png(CLIENT_PHOTO_MAX_BYTES + 1));
    expect(await verify(client, [p])).toMatchObject({
      ok: false,
      reason: "too-large",
      limitBytes: CLIENT_PHOTO_MAX_BYTES,
    });
    expect(await exists(p)).toBe(false);
  });

  it("refuses a name outside the client-photo folder, and a logo", async () => {
    const outside = `org/${org}/company/${company}/${randomUUID()}/x.png`;
    const logo = `org/${org}/company/${company}/client-logo/2/logo.png`;
    await put(outside, png());
    await put(logo, png());
    for (const path of [outside, logo]) {
      expect(await verify(client, [path])).toMatchObject({
        ok: false,
        reason: "invalid",
      });
      expect(await exists(path)).toBe(true);
    }
  });

  it("refuses another company's photo and removes nothing", async () => {
    const theirs = await put(slot(1, otherCompany), png());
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
    const p = await put(slot(3), page);
    expect(await verify(otherClient, [p])).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(await exists(p)).toBe(true);
    await bucket().remove([p]);
  });

  it("says failed for a file that was never sent", async () => {
    expect(await verify(client, [slot(4)])).toMatchObject({
      ok: false,
      reason: "failed",
    });
  });
});

describe("a client can never delete or write a stored photo", () => {
  let session: SupabaseClient;

  beforeAll(async () => {
    const email = `p3-25b-${randomUUID()}@example.test`;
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

  it("cannot remove a stored photo with its own session", async () => {
    await clearPhotos();
    const p = await put(slot(1), png());
    const removed = await session.storage.from(MEDIA_BUCKET).remove([p]);
    expect(removed.data ?? []).toHaveLength(0);
    expect(await exists(p)).toBe(true);
  });

  it("cannot write or replace a photo with its own session", async () => {
    const p = slot(2);
    const made = await session.storage
      .from(MEDIA_BUCKET)
      .upload(p, png(), { contentType: "image/png" });
    expect(made.error).not.toBeNull();
    expect(await exists(p)).toBe(false);
    const over = await session.storage
      .from(MEDIA_BUCKET)
      .upload(slot(1), page, { contentType: "image/png", upsert: true });
    expect(over.error).not.toBeNull();
  });

  it("the steps of the upload leave a stored photo in place", async () => {
    const p = slot(1);
    await prepare(client);
    await verifyClientPhoto(
      actor(client),
      { companyId: company },
      { paths: [p] },
    );
    expect(await exists(p)).toBe(true);
  });
});

describe("the answers are checked again when they are sent", () => {
  const submitActor = (who: string) => ({
    db,
    organisationId: org,
    authorId: who,
    mediaApiUrl: API,
  });
  const photoFor = (path: string, alt = "The shop front") => ({
    url: publicUrl(API, path),
    width: 10,
    height: 10,
    alt,
  });
  const send = (who: string, companyId: string, photos: unknown[]) =>
    submitClientAnswers(submitActor(who), {
      companyId,
      answers: { ...bakery, proof: { photos } },
    });

  it("refuses a photo that is any other address, and a stored file of another company or of the logo folder", async () => {
    await clearPhotos();
    await clearPhotos(otherCompany);
    const theirs = await put(slot(1, otherCompany), png());
    const logo = await put(
      `org/${org}/company/${company}/client-logo/3/logo.png`,
      png(),
    );
    for (const photo of [
      { url: "https://evil.example/x.png", width: 10, height: 10, alt: "x" },
      photoFor(theirs),
      photoFor(logo),
      photoFor(`org/${org}/company/${company}/${randomUUID()}/x.png`),
    ]) {
      expect(await send(client, company, [photo])).toEqual({
        ok: false,
        code: "photos_rejected",
      });
    }
    expect(await exists(theirs)).toBe(true);
    expect(await exists(logo)).toBe(true);
  });

  it("refuses the same stored photo twice", async () => {
    const p = await put(slot(1), png());
    expect(await send(client, company, [photoFor(p), photoFor(p)])).toEqual({
      ok: false,
      code: "photos_rejected",
    });
  });

  it("refuses and removes a photo whose stored file is not a picture", async () => {
    const p = await put(slot(2), page);
    expect(await send(client, company, [photoFor(p)])).toEqual({
      ok: false,
      code: "photos_rejected",
    });
    expect(await exists(p)).toBe(false);
  });

  it("saves the answers with photos that read back well", async () => {
    const one = await put(slot(6), png());
    const two = await put(slot(7), png());
    const out = await send(client, company, [photoFor(one), photoFor(two)]);
    expect(out).toMatchObject({ ok: true });
  });

  it("leaves a team member's own upload alone (the media library's)", async () => {
    const theirs = `org/${org}/company/${otherCompany}/${randomUUID()}/x.png`;
    const out = await send(admin, otherCompany, [photoFor(theirs)]);
    expect(out).toMatchObject({ ok: true });
  });
});
