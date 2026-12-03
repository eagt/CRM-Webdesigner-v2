import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importScrapedMedia, supabaseMediaStore } from "@/crm/media/import";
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

// P7.4: imported pictures written to the real `media` bucket through
// `supabaseMediaStore`, with a signed-in person's client, so the storage
// policies decide: admin and team of the organisation write; a client, an
// admin of another organisation and nobody signed in cannot. The pictures
// are synthetic and come from a fake `fetch`; only the local stack is called.

const A = ORG_IDS.A;
const B = ORG_IDS.B;
const written: string[] = [];
let n = 0;
const unique = () => `0000aaaa-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const asDb = (client: SupabaseClient) =>
  client as unknown as SupabaseClient<Database>;

function store(client: SupabaseClient, org = A) {
  const inner = supabaseMediaStore(asDb(client), org, supabaseConfig().apiUrl);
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
  });
}, 60_000);

afterAll(async () => {
  if (written.length) {
    await serviceClient().storage.from(MEDIA_BUCKET).remove(written);
  }
  await withPg(async (db) => {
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

const path = (org: string, file: string) => `org/${org}/${unique()}/${file}`;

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

describe("importScrapedMedia with the real bucket", () => {
  const pictures: Record<
    string,
    { type: string; body: Uint8Array<ArrayBuffer> }
  > = {
    [`${ORIGIN}/img/logo.png`]: { type: "image/png", body: png(240, 80) },
    [`${ORIGIN}/img/loaf.jpg`]: { type: "image/jpeg", body: jpeg(1600, 900) },
    [`${ORIGIN}/img/oven.jpg`]: { type: "image/jpeg", body: jpeg(1200, 800) },
  };
  const fakeFetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const route = pictures[url];
    if (!route) return new Response("", { status: 404 });
    const response = new Response(route.body, {
      headers: { "content-type": route.type },
    });
    Object.defineProperty(response, "url", { value: url });
    return response;
  }) as typeof globalThis.fetch;

  it("an admin's import stores every picture and returns a valid spec that points at them", async () => {
    const mapped = bakeryMapped();
    const result = await importScrapedMedia({
      organisationId: A,
      store: store(await signInAs("admin")),
      limitBytes: 50 * 1024 * 1024,
      fetch: fakeFetch,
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
      expect(url).toContain(`/media/org/${A}/`);
      expect((await fetch(url)).status).toBe(200);
    }
  });

  it("a client's import writes nothing and reports every picture", async () => {
    const mapped = bakeryMapped();
    const result = await importScrapedMedia({
      organisationId: A,
      store: store(await signInAs("client")),
      limitBytes: 50 * 1024 * 1024,
      fetch: fakeFetch,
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
