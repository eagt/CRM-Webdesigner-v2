import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  discardImportedMedia,
  importScrapedMedia,
  supabaseMediaStore,
} from "@/crm/media/import";
import { MEDIA_BUCKET } from "@/crm/media/paths";
import { siteSpecSchema } from "@/spec";
import type { Database } from "@/types/database.types";
import { bakeryMapped, ORIGIN } from "../ai/scrape-helpers";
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
import { jpeg, png } from "../scrape/image-bytes";
import { publicResolver } from "../scrape/net";

// P7.4: imported pictures written to the real `media` bucket through
// `supabaseMediaStore`, with a signed-in person's client, so the storage
// policies decide: admin and team of the organisation write; a client, an
// admin of another organisation and nobody signed in cannot. The pictures
// are synthetic and come from a fake `fetch`; only the local stack is called.

const A = ORG_IDS.A;
const B = ORG_IDS.B;
const COMPANY_A = "aaaaaaaa-7444-4444-8444-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-7444-4444-8444-bbbbbbbbbbbb";
const written: string[] = [];
let n = 0;
const unique = () => `0000aaaa-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const asDb = (client: SupabaseClient) =>
  client as unknown as SupabaseClient<Database>;

function store(client: SupabaseClient, org = A, company = COMPANY_A) {
  const inner = supabaseMediaStore(
    asDb(client),
    org,
    company,
    supabaseConfig().apiUrl,
    asDb(serviceClient()),
  );
  return {
    ...inner,
    async put(path: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
      const ok = await inner.put(path, bytes, type);
      if (ok) written.push(path);
      return ok;
    },
  };
}

beforeAll(async () => {
  await setupRlsFixture();
  await withPg(async (db) => {
    for (const [key, id] of Object.entries(ORG_IDS)) {
      await db.query(
        "insert into public.organisations (id, name) values ($1, $2)",
        [id, `Media import test ${key}`],
      );
    }
    for (const p of Object.values(PERSONAS)) {
      await db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, $3)",
        [ORG_IDS[p.org], userId(p.key), p.role],
      );
    }
    await db.query(
      `insert into public.companies (id, organisation_id, name)
       values ($1, $2, 'Media import test'), ($3, $4, 'Media import test')`,
      [COMPANY_A, A, COMPANY_B, B],
    );
    await db.query(
      `insert into public.company_assignments (organisation_id, company_id, user_id)
       values ($1, $2, $3), ($1, $2, $4)`,
      [A, COMPANY_A, userId("team"), userId("client")],
    );
  });
}, 60_000);

afterAll(async () => {
  if (written.length) {
    await serviceClient().storage.from(MEDIA_BUCKET).remove(written);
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

const path = (org: string, file: string) =>
  `org/${org}/company/${COMPANY_A}/${unique()}/${file}`;

describe("supabaseMediaStore against the real bucket", () => {
  it.each(["admin", "team"] as const)(
    "%s of the organisation writes a picture, served from its public address",
    async (who) => {
      const s = store(await signInAs(who));
      const at = path(A, `${who}.png`);
      expect(await s.put(at, png(4, 3), "image/png")).toBe(true);
      const served = await fetch(s.publicUrl(at));
      expect(served.status).toBe(200);
      expect(served.headers.get("content-type")).toBe("image/png");
    },
  );

  it.each(["client", "outsider"] as const satisfies readonly PersonaKey[])(
    "%s cannot write into the organisation",
    async (who) => {
      const s = store(await signInAs(who));
      expect(await s.put(path(A, `${who}.png`), png(4, 3), "image/png")).toBe(
        false,
      );
    },
  );

  it("nobody signed in cannot write", async () => {
    const s = store(anonClient());
    expect(await s.put(path(A, "anon.png"), png(4, 3), "image/png")).toBe(
      false,
    );
  });

  it("never overwrites a file", async () => {
    const s = store(await signInAs("admin"));
    const at = path(A, "once.png");
    expect(await s.put(at, png(4, 3), "image/png")).toBe(true);
    expect(await s.put(at, png(8, 6), "image/png")).toBe(false);
  });

  it("counts what the organisation stores", async () => {
    const s = store(await signInAs("admin"));
    expect(await s.used()).toBeGreaterThan(0);
  });
});

const pictures: Record<
  string,
  { type: string; body: Uint8Array<ArrayBuffer> }
> = {
  [`${ORIGIN}/img/logo.png`]: { type: "image/png", body: png(240, 80) },
  [`${ORIGIN}/img/loaf.jpg`]: { type: "image/jpeg", body: jpeg(1600, 900) },
  [`${ORIGIN}/img/oven.jpg`]: { type: "image/jpeg", body: jpeg(1200, 800) },
};
const picturesFetch = (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  const route = pictures[url];
  if (!route) return new Response("", { status: 404 });
  const response = new Response(route.body, {
    headers: { "content-type": route.type },
  });
  Object.defineProperty(response, "url", { value: url });
  return response;
}) as typeof globalThis.fetch;

// P7.7: the files of an import that is not saved are removed with the same
// person's client, so the storage policies decide again: admin and team of
// the organisation remove; a client, an admin of another organisation and
// nobody signed in remove nothing.
describe("supabaseMediaStore.remove against the real bucket", () => {
  async function stored(file: string): Promise<string> {
    const s = store(await signInAs("admin"));
    const at = path(A, file);
    expect(await s.put(at, png(4, 3), "image/png")).toBe(true);
    return at;
  }
  const served = async (at: string) =>
    (await fetch(store(anonClient()).publicUrl(at))).status;

  it.each(["admin", "team"] as const)(
    "%s of the organisation removes an imported file",
    async (who) => {
      const at = await stored(`remove-${who}.png`);
      const s = store(await signInAs(who));
      expect(await s.remove([at])).toEqual([at]);
      expect(await served(at)).not.toBe(200);
    },
  );

  it.each(["client", "outsider"] as const satisfies readonly PersonaKey[])(
    "%s removes nothing",
    async (who) => {
      const at = await stored(`keep-${who}.png`);
      const s = store(await signInAs(who));
      expect(await s.remove([at])).toEqual([]);
      expect(await served(at)).toBe(200);
    },
  );

  it("an admin of another organisation's store refuses the path before asking", async () => {
    const at = await stored("keep-other-org.png");
    const s = store(await signInAs("outsider"), B, COMPANY_B);
    expect(await s.remove([at])).toEqual([]);
    expect(await served(at)).toBe(200);
  });

  it("nobody signed in removes nothing", async () => {
    const at = await stored("keep-anon.png");
    expect(await store(anonClient()).remove([at])).toEqual([]);
    expect(await served(at)).toBe(200);
  });

  it("an admin's failed save: discardImportedMedia removes every file the import stored", async () => {
    const mapped = bakeryMapped();
    const s = store(await signInAs("admin"));
    const result = await importScrapedMedia({
      organisationId: A,
      companyId: COMPANY_A,
      store: s,
      limitBytes: 50 * 1024 * 1024,
      fetch: picturesFetch,
      resolve: publicResolver,
      ai: null,
      spec: mapped.spec,
      pictures: mapped.pictures,
      logo: mapped.logo,
      unique,
    });
    expect(result.stored).toHaveLength(3);
    const outcome = await discardImportedMedia(s, result.stored);
    expect(outcome.left).toEqual([]);
    for (const at of result.stored) expect(await served(at)).not.toBe(200);
  });
});

describe("importScrapedMedia with the real bucket", () => {
  const fakeFetch = picturesFetch;

  it("an admin's import stores every picture and returns a valid spec that points at them", async () => {
    const mapped = bakeryMapped();
    const result = await importScrapedMedia({
      organisationId: A,
      companyId: COMPANY_A,
      store: store(await signInAs("admin")),
      limitBytes: 50 * 1024 * 1024,
      fetch: fakeFetch,
      resolve: publicResolver,
      ai: null,
      spec: mapped.spec,
      pictures: mapped.pictures,
      logo: mapped.logo,
      unique,
    });
    expect(result.skipped).toEqual([]);
    expect(siteSpecSchema.parse(result.spec)).toEqual(result.spec);
    expect(result.spec.mediaLibrary).toHaveLength(3);
    for (const item of result.spec.mediaLibrary) {
      expect(item.licenceNote).toMatch(/^Imported from source: https:\/\//);
      const url = item.kind === "image" ? item.url : "";
      expect(url).toContain(`/media/org/${A}/company/${COMPANY_A}/`);
      expect((await fetch(url)).status).toBe(200);
    }
  });

  it("a client's import writes nothing and reports every picture", async () => {
    const mapped = bakeryMapped();
    const result = await importScrapedMedia({
      organisationId: A,
      companyId: COMPANY_A,
      store: store(await signInAs("client")),
      limitBytes: 50 * 1024 * 1024,
      fetch: fakeFetch,
      resolve: publicResolver,
      ai: null,
      spec: mapped.spec,
      pictures: mapped.pictures,
      logo: mapped.logo,
      unique,
    });
    expect(result.spec.mediaLibrary).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      "store-failed",
      "store-failed",
      "store-failed",
    ]);
  });
});
