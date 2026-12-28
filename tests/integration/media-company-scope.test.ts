import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MEDIA_BUCKET } from "@/crm/media/paths";
import { SiteFixtures } from "../helpers/site-fixtures";
import {
  anonClient,
  serviceClient,
  supabaseConfig,
  withPg,
} from "../helpers/supabase";

// X.3c (audit F-01): the storage policies of the `media` bucket decide by the
// company in the path, `org/<organisation>/company/<company>/...`, for reads
// and for writes. Reading here means listing: the bucket is public, so a file
// whose full name is known is served to anyone, on purpose. Real sign-ins for every role, a second company of the same
// organisation and a second organisation. A file stored under an older
// name (no company folder) is reachable by an administrator only (X.30).

const fixtures = new SiteFixtures();
const service = serviceClient();
const bucket = () => service.storage.from(MEDIA_BUCKET);
const PASSWORD = "scope-test-password-1";
const PNG = new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], {
  type: "image/png",
});

const KEYS = [
  "admin",
  "team",
  "otherTeam",
  "unassigned",
  "client",
  "otherClient",
  "outsider",
] as const;
type Key = (typeof KEYS)[number];
type Caller = Key | "anon";

const ids = {} as Record<Key, string>;
const dbs = {} as Record<Caller, SupabaseClient>;
let org: string;
let otherOrg: string;
/** `team` and `client` are on it. */
let company: string;
/** `otherTeam` and `otherClient` are on it. Same organisation. */
let otherCompany: string;
let foreignCompany: string;
const written = new Set<string>();

const inCompany = (file: string, p = company, o = org) =>
  `org/${o}/company/${p}/${randomUUID()}/${file}`;
const legacy = (file: string, o = org) => `org/${o}/${randomUUID()}/${file}`;

async function put(path: string): Promise<string> {
  const { error } = await bucket().upload(path, PNG, {
    contentType: "image/png",
  });
  if (error) throw error;
  written.add(path);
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

/** Does the person's own listing of the file's folder show the file? */
async function lists(who: Caller, path: string): Promise<boolean> {
  const at = path.lastIndexOf("/");
  const { data } = await dbs[who].storage
    .from(MEDIA_BUCKET)
    .list(path.slice(0, at));
  return (data ?? []).some((o) => o.name === path.slice(at + 1));
}

async function uploads(who: Caller, path: string, upsert = false) {
  const { error } = await dbs[who].storage
    .from(MEDIA_BUCKET)
    .upload(path, PNG, { contentType: "image/png", upsert });
  if (!error) written.add(path);
  return !error;
}

async function removes(who: Caller, path: string): Promise<boolean> {
  await dbs[who].storage.from(MEDIA_BUCKET).remove([path]);
  return !(await exists(path));
}

async function moves(who: Caller, from: string, to: string): Promise<boolean> {
  const { error } = await dbs[who].storage.from(MEDIA_BUCKET).move(from, to);
  if (!error) written.add(to);
  return !error;
}

async function copies(who: Caller, from: string, to: string): Promise<boolean> {
  const { error } = await dbs[who].storage.from(MEDIA_BUCKET).copy(from, to);
  if (!error) written.add(to);
  return !error;
}

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  const { apiUrl, publishableKey } = supabaseConfig();
  for (const key of KEYS) {
    const email = `x3c-${key}-${run}@example.test`;
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw error;
    ids[key] = data.user.id;
    const client = createClient(apiUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signIn = await client.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (signIn.error) throw signIn.error;
    dbs[key] = client;
  }
  dbs.anon = anonClient();
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, ids.admin, "admin");
  for (const k of ["team", "otherTeam", "unassigned"] as const)
    await fixtures.member(org, ids[k], "team");
  for (const k of ["client", "otherClient"] as const)
    await fixtures.member(org, ids[k], "client");
  await fixtures.member(otherOrg, ids.outsider, "admin");
  company = await fixtures.company(org);
  otherCompany = await fixtures.company(org);
  foreignCompany = await fixtures.company(otherOrg);
  await withPg((pg) =>
    pg.query(
      `insert into public.company_assignments (organisation_id, company_id, user_id)
       values ($1, $2, $4), ($1, $2, $5), ($1, $3, $6), ($1, $3, $7)`,
      [
        org,
        company,
        otherCompany,
        ids.team,
        ids.client,
        ids.otherTeam,
        ids.otherClient,
      ],
    ),
  );
}, 120_000);

afterAll(async () => {
  if (written.size) await bucket().remove([...written]);
  await fixtures.cleanup();
  for (const id of Object.values(ids)) await service.auth.admin.deleteUser(id);
}, 120_000);

describe("reading (listing) a company's files", () => {
  let file: string;
  beforeAll(async () => {
    file = await put(inCompany("read.png"));
  });

  it.each(["admin", "team", "client"] as const)("%s sees it", async (who) => {
    expect(await lists(who, file)).toBe(true);
  });

  it.each([
    "otherTeam",
    "unassigned",
    "otherClient",
    "outsider",
    "anon",
  ] as const)("%s does not", async (who) => {
    expect(await lists(who, file)).toBe(false);
  });

  it("walking the organisation's folder shows a client only their own company", async () => {
    await put(inCompany("theirs.png", otherCompany));
    const { data } = await dbs.client.storage
      .from(MEDIA_BUCKET)
      .list(`org/${org}/company`);
    expect((data ?? []).map((o) => o.name)).toEqual([company]);
  });

  it("the public address still serves it, so published sites keep their pictures", async () => {
    const { apiUrl } = supabaseConfig();
    const response = await fetch(
      `${apiUrl}/storage/v1/object/public/${MEDIA_BUCKET}/${file}`,
    );
    expect(response.status).toBe(200);
  });
});

describe("adding a file", () => {
  it.each(["admin", "team"] as const)("%s can", async (who) => {
    expect(await uploads(who, inCompany("add.png"))).toBe(true);
  });

  it.each([
    "otherTeam",
    "unassigned",
    "client",
    "otherClient",
    "outsider",
    "anon",
  ] as const)("%s cannot", async (who) => {
    expect(await uploads(who, inCompany("add.png"))).toBe(false);
  });

  it("not even an administrator, into another organisation's company named under their own", async () => {
    expect(await uploads("admin", inCompany("x.png", foreignCompany))).toBe(
      false,
    );
  });

  it("not even an administrator, into a company that does not exist", async () => {
    expect(await uploads("admin", inCompany("x.png", randomUUID()))).toBe(
      false,
    );
  });

  it.each(["admin", "team"] as const)(
    "%s cannot add a new file at an old, company-less name",
    async (who) => {
      expect(await uploads(who, legacy("new.png"))).toBe(false);
    },
  );

  it.each(["admin", "team"] as const)(
    "%s cannot add a font, which only the server writes",
    async (who) => {
      expect(await uploads(who, inCompany("font.woff2"))).toBe(false);
    },
  );

  // X.3i: a name says what a file is. The app only ever makes names that end
  // in the extension of the checked type, so the policies refuse the rest
  // (a page or a script stored under an image's type).
  it.each(["admin", "team"] as const)(
    "%s cannot add a file whose name is not an image, video or caption name",
    async (who) => {
      for (const file of [
        "page.html",
        "x.svg",
        "x.js",
        "noextension",
        "x.png.html",
      ]) {
        expect(await uploads(who, inCompany(file))).toBe(false);
      }
    },
  );

  it.each(["admin", "team"] as const)(
    "%s can still add every kind the app makes",
    async (who) => {
      for (const file of ["a.jpg", "a.PNG", "a-480w.webp", "a.avif", "a.gif"]) {
        expect(await uploads(who, inCompany(file))).toBe(true);
      }
    },
  );

  it.each(["admin", "team"] as const)(
    "%s cannot rename or copy a file to a name that is not a media name",
    async (who) => {
      const from = await put(inCompany("source.png"));
      expect(await moves(who, from, inCompany("moved.html"))).toBe(false);
      expect(await copies(who, from, inCompany("copied.svg"))).toBe(false);
    },
  );

  it("nobody adds to an archived company", async () => {
    const archived = await fixtures.company(org);
    await withPg((pg) =>
      pg.query(
        "update public.companies set archived_at = now() where id = $1",
        [archived],
      ),
    );
    expect(await uploads("admin", inCompany("x.png", archived))).toBe(false);
  });
});

describe("overwriting a file", () => {
  it.each(["admin", "team"] as const)("%s can", async (who) => {
    const file = await put(inCompany("over.png"));
    expect(await uploads(who, file, true)).toBe(true);
  });

  it.each([
    "otherTeam",
    "unassigned",
    "client",
    "otherClient",
    "outsider",
    "anon",
  ] as const)("%s cannot", async (who) => {
    const file = await put(inCompany("over.png"));
    expect(await uploads(who, file, true)).toBe(false);
  });
});

describe("removing a file", () => {
  it.each(["admin", "team"] as const)("%s can", async (who) => {
    expect(await removes(who, await put(inCompany("gone.png")))).toBe(true);
  });

  it.each([
    "otherTeam",
    "unassigned",
    "client",
    "otherClient",
    "outsider",
    "anon",
  ] as const)("%s cannot", async (who) => {
    expect(await removes(who, await put(inCompany("kept.png")))).toBe(false);
  });
});

describe("moving and copying between companies", () => {
  it("a team member cannot move a file of their company into another", async () => {
    const file = await put(inCompany("m.png"));
    expect(await moves("team", file, inCompany("m.png", otherCompany))).toBe(
      false,
    );
    expect(await exists(file)).toBe(true);
  });

  it("a team member cannot move another company's file into theirs", async () => {
    const file = await put(inCompany("m.png", otherCompany));
    expect(await moves("team", file, inCompany("m.png"))).toBe(false);
    expect(await exists(file)).toBe(true);
  });

  it("a team member cannot copy another company's file into theirs", async () => {
    const file = await put(inCompany("c.png", otherCompany));
    expect(await copies("team", file, inCompany("c.png"))).toBe(false);
  });

  it("a team member can copy within their own company", async () => {
    const file = await put(inCompany("c.png"));
    expect(await copies("team", file, inCompany("c.png"))).toBe(true);
  });
});

describe("files stored under an older name (no company folder)", () => {
  // X.30 removed the record that gave a company access to these. Only an
  // administrator of the organisation reaches one through the API; the public
  // address still works.
  let old: string;
  let foreign: string;

  beforeAll(async () => {
    old = await put(legacy("old.png"));
    foreign = await put(legacy("foreign.png", otherOrg));
  });

  it.each([
    ["admin", () => old, true],
    ["team", () => old, false],
    ["client", () => old, false],
    ["otherTeam", () => old, false],
    ["unassigned", () => old, false],
    ["anon", () => old, false],
    ["team", () => foreign, false],
    ["client", () => foreign, false],
    ["outsider", () => foreign, true],
  ] as const)("%s reading %#: %s", async (who, path, allowed) => {
    expect(await lists(who, path())).toBe(allowed);
  });

  it("keeps its name and its public address", async () => {
    const { apiUrl } = supabaseConfig();
    expect(await exists(old)).toBe(true);
    const response = await fetch(
      `${apiUrl}/storage/v1/object/public/${MEDIA_BUCKET}/${old}`,
    );
    expect(response.status).toBe(200);
  });

  it.each(["team", "otherTeam", "client"] as const)(
    "%s cannot overwrite or remove one",
    async (who) => {
      expect(await uploads(who, old, true)).toBe(false);
      expect(await removes(who, old)).toBe(false);
    },
  );

  it("an assigned team member cannot move one into their company", async () => {
    expect(await moves("team", old, inCompany("old.png"))).toBe(false);
    expect(await exists(old)).toBe(true);
  });

  it("an administrator can remove one", async () => {
    expect(await removes("admin", old)).toBe(true);
  });
});
