import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ORG_IDS,
  PERSONAS,
  setupRlsFixture,
  signInAs,
  teardownRlsFixture,
  userId,
  type PersonaKey,
} from "../helpers/rls";
import {
  anonClient,
  serviceClient,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";
import { MEDIA_BUCKET, buildMediaPath } from "@/crm/media/paths";
import { prepareUploads, orgStorageUsage } from "@/crm/media/uploads";
import { putToSignedUrl } from "@/crm/media/send";
import { serviceDb } from "../helpers/supabase";

// P4.4: storage RLS for the `media` bucket, on the files of one company that
// the team member and the client are on (X.3c; the per-company rules are in
// `media-company-scope.test.ts`). Every role of organisation A, a
// user of organisation B, and escape attempts through the object name. The
// fixture's two organisations are inserted into the real `organisations` and
// `memberships` tables for this file and removed again.

const A = ORG_IDS.A;
const COMPANY_A = "aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa";
const uploader = () => ({
  db: serviceDb(),
  organisationId: A,
  companyId: COMPANY_A,
  authorId: userId("admin"),
});
const B = ORG_IDS.B;
const PNG = new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], {
  type: "image/png",
});
const COMPANY_B = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const folder = (org: string) =>
  `org/${org}/company/${org === A ? COMPANY_A : COMPANY_B}/t`;
const name = (org: string, file: string) => `${folder(org)}/${file}`;

async function upload(persona: PersonaKey, path: string) {
  const db = await signInAs(persona);
  return db.storage
    .from(MEDIA_BUCKET)
    .upload(path, PNG, { contentType: "image/png" });
}

beforeAll(async () => {
  await setupRlsFixture();
  await withPg(async (db) => {
    for (const [key, id] of Object.entries(ORG_IDS)) {
      await db.query(
        "insert into public.organisations (id, name) values ($1, $2)",
        [id, `Media test ${key}`],
      );
    }
    for (const p of Object.values(PERSONAS)) {
      await db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, $3)",
        [ORG_IDS[p.org], userId(p.key), p.role],
      );
    }
    await db.query(
      "insert into public.companies (id, organisation_id, name) values ($1, $2, $3)",
      [COMPANY_A, A, "Media test"],
    );
    await db.query(
      "insert into public.companies (id, organisation_id, name) values ($1, $2, $3)",
      [COMPANY_B, B, "Media test"],
    );
    await db.query(
      `insert into public.company_assignments (organisation_id, company_id, user_id)
       values ($1, $2, $3), ($1, $2, $4)`,
      [A, COMPANY_A, userId("team"), userId("client")],
    );
  });
}, 60_000);

afterAll(async () => {
  const admin = serviceClient();
  for (const org of [A, B]) {
    const { data } = await admin.storage.from(MEDIA_BUCKET).list(folder(org));
    const paths = (data ?? []).map((o) => name(org, o.name));
    if (paths.length) await admin.storage.from(MEDIA_BUCKET).remove(paths);
  }
  await withPg(async (db) => {
    await db.query(
      "delete from public.company_assignments where organisation_id = any($1)",
      [[A, B]],
    );
    await db.query(
      "delete from public.companies where organisation_id = any($1)",
      [[A, B]],
    );
    await db.query(
      "delete from public.memberships where organisation_id = any($1)",
      [[A, B]],
    );
    await db.query("delete from public.organisations where id = any($1)", [
      [A, B],
    ]);
  });
  await teardownRlsFixture();
}, 60_000);

describe("the media bucket", () => {
  it("exists, is public for reads, caps files at 50 MiB and refuses SVG", async () => {
    const { data } = await serviceClient().storage.getBucket(MEDIA_BUCKET);
    expect(data?.public).toBe(true);
    expect(data?.file_size_limit).toBe(50 * 1024 * 1024);
    expect(data?.allowed_mime_types).not.toContain("image/svg+xml");
    expect(data?.allowed_mime_types).toContain("video/mp4");
    expect(data?.allowed_mime_types).toContain("font/woff2");
  });
});

describe("uploads", () => {
  it.each(["admin", "team"] as const)(
    "%s cannot bypass the checked font upload path",
    async (who) => {
      const db = await signInAs(who);
      const result = await db.storage
        .from(MEDIA_BUCKET)
        .upload(
          name(A, `${who}.woff2`),
          new Blob(["wOF2fake"], { type: "font/woff2" }),
          { contentType: "font/woff2" },
        );
      expect(result.error).not.toBeNull();
    },
  );

  it.each(["admin", "team"] as const)(
    "%s uploads under their own organisation",
    async (who) => {
      const { error } = await upload(who, name(A, `${who}.png`));
      expect(error).toBeNull();
    },
  );

  it("a client cannot upload (clients never add or delete content)", async () => {
    const { error } = await upload("client", name(A, "client.png"));
    expect(error).not.toBeNull();
    const { data } = await serviceClient()
      .storage.from(MEDIA_BUCKET)
      .list(folder(A));
    expect(data?.map((o) => o.name)).not.toContain("client.png");
  });

  it("nobody signed in cannot upload", async () => {
    const { error } = await anonClient()
      .storage.from(MEDIA_BUCKET)
      .upload(name(A, "anon.png"), PNG, { contentType: "image/png" });
    expect(error).not.toBeNull();
  });

  it("an admin of another organisation cannot upload into this one", async () => {
    const { error } = await upload("outsider", name(A, "outsider.png"));
    expect(error).not.toBeNull();
  });

  it("the other organisation's admin can upload to their own prefix", async () => {
    const { error } = await upload("outsider", name(B, "b.png"));
    expect(error).toBeNull();
  });

  it.each([
    ["a path outside any org prefix", () => "loose.png"],
    ["the org folder itself with no folder level", () => `org/${A}`],
    [
      "climbing out of the prefix into another org",
      () => `org/${A}/../${B}/x.png`.replace(`../${B}`, `../../org/${B}`),
    ],
    ["an upper-case organisation id", () => `org/${A.toUpperCase()}/x.png`],
    [
      "a prefix that only starts like the organisation id",
      () => `org/${A}0/x.png`,
    ],
    ["another organisation's prefix", () => name(B, "stolen.png")],
  ])("an admin of A cannot write %s", async (_label, make) => {
    const { error } = await upload("admin", make());
    expect(error).not.toBeNull();
  });

  it("a dot segment is normalised by the API into the same prefix, never out of it", async () => {
    const { data, error } = await upload("admin", `${folder(A)}/./dot.png`);
    expect(error).toBeNull();
    expect(data?.path.startsWith(`org/${A}/`)).toBe(true);
    await serviceClient()
      .storage.from(MEDIA_BUCKET)
      .remove([name(A, "dot.png")]);
  });

  it("the bucket refuses SVG and a file over its type list", async () => {
    const db = await signInAs("admin");
    const svg = new Blob(["<svg xmlns='http://www.w3.org/2000/svg'/>"], {
      type: "image/svg+xml",
    });
    const { error } = await db.storage
      .from(MEDIA_BUCKET)
      .upload(name(A, "x.svg"), svg, { contentType: "image/svg+xml" });
    expect(error).not.toBeNull();
  });
});

describe("listing and reading through the API", () => {
  it.each(["admin", "team", "client"] as const)(
    "%s lists their company's files",
    async (who) => {
      const db = await signInAs(who);
      const { data, error } = await db.storage
        .from(MEDIA_BUCKET)
        .list(folder(A));
      expect(error).toBeNull();
      expect(data?.map((o) => o.name)).toContain("admin.png");
    },
  );

  it("another organisation's admin sees nothing of A", async () => {
    const db = await signInAs("outsider");
    const { data } = await db.storage.from(MEDIA_BUCKET).list(folder(A));
    expect(data ?? []).toHaveLength(0);
    const own = await db.storage.from(MEDIA_BUCKET).list(folder(B));
    expect(own.data?.map((o) => o.name)).toContain("b.png");
  });

  it("nobody signed in lists nothing", async () => {
    const { data } = await anonClient()
      .storage.from(MEDIA_BUCKET)
      .list(folder(A));
    expect(data ?? []).toHaveLength(0);
  });

  it("a file is served from its public address (the bucket is public for reads, on purpose)", async () => {
    const { apiUrl } = supabaseConfig();
    const response = await fetch(
      `${apiUrl}/storage/v1/object/public/${MEDIA_BUCKET}/${name(A, "admin.png")}`,
    );
    expect(response.status).toBe(200);
  });
});

describe("changing and removing", () => {
  it("a client cannot remove a file", async () => {
    const db = await signInAs("client");
    const { data } = await db.storage
      .from(MEDIA_BUCKET)
      .remove([name(A, "admin.png")]);
    expect(data ?? []).toHaveLength(0);
    const { data: still } = await serviceClient()
      .storage.from(MEDIA_BUCKET)
      .list(folder(A));
    expect(still?.map((o) => o.name)).toContain("admin.png");
  });

  it("another organisation's admin cannot remove or overwrite it", async () => {
    const db = await signInAs("outsider");
    const removed = await db.storage
      .from(MEDIA_BUCKET)
      .remove([name(A, "admin.png")]);
    expect(removed.data ?? []).toHaveLength(0);
    const over = await db.storage
      .from(MEDIA_BUCKET)
      .upload(name(A, "admin.png"), PNG, {
        upsert: true,
        contentType: "image/png",
      });
    expect(over.error).not.toBeNull();
  });

  it("a team member can remove a file of their organisation", async () => {
    const db = await signInAs("team");
    const { data, error } = await db.storage
      .from(MEDIA_BUCKET)
      .remove([name(A, "team.png")]);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });
});

describe("prepareUploads (the server step) against the real bucket", () => {
  it("returns a signed address under the actor's own organisation, and the file arrives", async () => {
    const outcome = await prepareUploads(
      uploader(),
      null,
      {
        kind: "image",
        files: [
          { name: "Hero Shot.png", size: PNG.size, type: "image/png" },
          {
            name: "Hero Shot.png",
            size: PNG.size,
            type: "image/png",
            width: 480,
          },
        ],
      },
      supabaseConfig().apiUrl,
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    for (const item of outcome.uploads) {
      expect(item.path.startsWith(`org/${A}/company/${COMPANY_A}/`)).toBe(true);
      const sent = await putToSignedUrl(item.signedUrl, PNG);
      expect(sent.ok).toBe(true);
      expect((await fetch(item.publicUrl)).status).toBe(200);
    }
    expect(outcome.uploads[1].path).toMatch(/hero-shot-480w\.png$/);
    await serviceClient()
      .storage.from(MEDIA_BUCKET)
      .remove(outcome.uploads.map((u) => u.path));
  });

  it("refuses a type, a size and a malformed request before signing anything", async () => {
    const actor = uploader();
    const url = supabaseConfig().apiUrl;
    expect(
      await prepareUploads(
        actor,
        null,
        {
          kind: "image",
          files: [{ name: "a.svg", size: 5, type: "image/svg+xml" }],
        },
        url,
      ),
    ).toMatchObject({ ok: false, reason: "type" });
    expect(
      await prepareUploads(
        actor,
        null,
        {
          kind: "image",
          files: [{ name: "a.png", size: 51 * 1024 * 1024, type: "image/png" }],
        },
        url,
      ),
    ).toMatchObject({ ok: false, reason: "too-large" });
    expect(
      await prepareUploads(actor, null, { kind: "image", files: [] }, url),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await prepareUploads(
        actor,
        null,
        {
          kind: "image",
          organisationId: B,
          files: [{ name: "a.png", size: 5, type: "image/png" }],
        },
        url,
      ),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("counts what an organisation has stored", async () => {
    const before = await orgStorageUsage(serviceDb(), A);
    const path = buildMediaPath({
      organisationId: A,
      companyId: COMPANY_A,
      fileName: "u.png",
      contentType: "image/png",
      unique: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
    })!;
    await serviceClient()
      .storage.from(MEDIA_BUCKET)
      .upload(path, PNG, { contentType: "image/png" });
    const after = await orgStorageUsage(serviceDb(), A);
    expect(after - before).toBe(PNG.size);
    await serviceClient().storage.from(MEDIA_BUCKET).remove([path]);
  });
});
