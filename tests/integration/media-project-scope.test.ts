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
// project in the path, `org/<organisation>/project/<project>/...`, for reads
// and for writes. Reading here means listing: the bucket is public, so a file
// whose full name is known is served to anyone, on purpose. Real sign-ins for every role, a second project of the same
// organisation and a second organisation. Files stored before X.3c keep their
// old names (saved versions hold their addresses): the project whose versions
// named them when the migration ran may read them.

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
let project: string;
/** `otherTeam` and `otherClient` are on it. Same organisation. */
let otherProject: string;
let foreignProject: string;
const written = new Set<string>();

const inProject = (file: string, p = project, o = org) =>
  `org/${o}/project/${p}/${randomUUID()}/${file}`;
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
  project = await fixtures.project(org);
  otherProject = await fixtures.project(org);
  foreignProject = await fixtures.project(otherOrg);
  await withPg((pg) =>
    pg.query(
      `insert into public.project_assignments (organisation_id, project_id, user_id)
       values ($1, $2, $4), ($1, $2, $5), ($1, $3, $6), ($1, $3, $7)`,
      [
        org,
        project,
        otherProject,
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

describe("reading (listing) a project's files", () => {
  let file: string;
  beforeAll(async () => {
    file = await put(inProject("read.png"));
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

  it("walking the organisation's folder shows a client only their own project", async () => {
    await put(inProject("theirs.png", otherProject));
    const { data } = await dbs.client.storage
      .from(MEDIA_BUCKET)
      .list(`org/${org}/project`);
    expect((data ?? []).map((o) => o.name)).toEqual([project]);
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
    expect(await uploads(who, inProject("add.png"))).toBe(true);
  });

  it.each([
    "otherTeam",
    "unassigned",
    "client",
    "otherClient",
    "outsider",
    "anon",
  ] as const)("%s cannot", async (who) => {
    expect(await uploads(who, inProject("add.png"))).toBe(false);
  });

  it("not even an administrator, into another organisation's project named under their own", async () => {
    expect(await uploads("admin", inProject("x.png", foreignProject))).toBe(
      false,
    );
  });

  it("not even an administrator, into a project that does not exist", async () => {
    expect(await uploads("admin", inProject("x.png", randomUUID()))).toBe(
      false,
    );
  });

  it.each(["admin", "team"] as const)(
    "%s cannot add a new file at an old, project-less name",
    async (who) => {
      expect(await uploads(who, legacy("new.png"))).toBe(false);
    },
  );

  it.each(["admin", "team"] as const)(
    "%s cannot add a font, which only the server writes",
    async (who) => {
      expect(await uploads(who, inProject("font.woff2"))).toBe(false);
    },
  );

  it("nobody adds to an archived project", async () => {
    const archived = await fixtures.project(org);
    await withPg((pg) =>
      pg.query("update public.projects set archived_at = now() where id = $1", [
        archived,
      ]),
    );
    expect(await uploads("admin", inProject("x.png", archived))).toBe(false);
  });
});

describe("overwriting a file", () => {
  it.each(["admin", "team"] as const)("%s can", async (who) => {
    const file = await put(inProject("over.png"));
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
    const file = await put(inProject("over.png"));
    expect(await uploads(who, file, true)).toBe(false);
  });
});

describe("removing a file", () => {
  it.each(["admin", "team"] as const)("%s can", async (who) => {
    expect(await removes(who, await put(inProject("gone.png")))).toBe(true);
  });

  it.each([
    "otherTeam",
    "unassigned",
    "client",
    "otherClient",
    "outsider",
    "anon",
  ] as const)("%s cannot", async (who) => {
    expect(await removes(who, await put(inProject("kept.png")))).toBe(false);
  });
});

describe("moving and copying between projects", () => {
  it("a team member cannot move a file of their project into another", async () => {
    const file = await put(inProject("m.png"));
    expect(await moves("team", file, inProject("m.png", otherProject))).toBe(
      false,
    );
    expect(await exists(file)).toBe(true);
  });

  it("a team member cannot move another project's file into theirs", async () => {
    const file = await put(inProject("m.png", otherProject));
    expect(await moves("team", file, inProject("m.png"))).toBe(false);
    expect(await exists(file)).toBe(true);
  });

  it("a team member cannot copy another project's file into theirs", async () => {
    const file = await put(inProject("c.png", otherProject));
    expect(await copies("team", file, inProject("c.png"))).toBe(false);
  });

  it("a team member can copy within their own project", async () => {
    const file = await put(inProject("c.png"));
    expect(await copies("team", file, inProject("c.png"))).toBe(true);
  });
});

describe("files stored before X.3c", () => {
  let mine: string;
  let theirs: string;
  let shared: string;
  let unreferenced: string;
  let foreign: string;

  const address = (path: string) =>
    `https://example.test/storage/v1/object/public/media/${path}`;
  const claim = () =>
    withPg((pg) => pg.query("select private.claim_legacy_media()"));
  const site = (projectId: string, paths: string[], o = org) =>
    fixtures.rawSite({
      organisationId: o,
      projectId,
      authorId: ids.admin,
      versions: [
        {
          version: 1,
          spec: {
            schemaVersion: 1,
            meta: { version: 1 },
            mediaLibrary: paths.map((p) => ({ url: address(p) })),
          },
        },
      ],
    });

  beforeAll(async () => {
    mine = await put(legacy("mine.png"));
    theirs = await put(legacy("theirs.png"));
    shared = await put(legacy("shared.png"));
    unreferenced = await put(legacy("unreferenced.png"));
    foreign = await put(legacy("foreign.png", otherOrg));
    // `foreign` is named by a site of this organisation: that must give nothing.
    await site(project, [mine, shared, foreign]);
    await site(otherProject, [theirs, shared]);
    await claim();
  });

  it.each([
    ["admin", () => mine, true],
    ["team", () => mine, true],
    ["client", () => mine, true],
    ["otherTeam", () => mine, false],
    ["unassigned", () => mine, false],
    ["otherClient", () => mine, false],
    ["outsider", () => mine, false],
    ["anon", () => mine, false],
    ["client", () => theirs, false],
    ["otherClient", () => theirs, true],
    ["client", () => shared, true],
    ["otherClient", () => shared, true],
    ["unassigned", () => shared, false],
    ["admin", () => unreferenced, true],
    ["team", () => unreferenced, false],
    ["client", () => unreferenced, false],
    ["team", () => foreign, false],
    ["client", () => foreign, false],
    ["outsider", () => foreign, true],
  ] as const)("%s reading %#: %s", async (who, path, allowed) => {
    expect(await lists(who, path())).toBe(allowed);
  });

  it("keep their names and their public addresses", async () => {
    const { apiUrl } = supabaseConfig();
    for (const path of [mine, theirs, shared, unreferenced]) {
      expect(await exists(path)).toBe(true);
      const response = await fetch(
        `${apiUrl}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`,
      );
      expect(response.status).toBe(200);
    }
  });

  it("naming another project's file in a later version gives no access to it", async () => {
    await site(project, [theirs]);
    await claim();
    expect(await lists("client", theirs)).toBe(false);
    expect(await lists("team", theirs)).toBe(false);
  });

  it.each(["team", "otherTeam", "client"] as const)(
    "%s cannot overwrite or remove one",
    async (who) => {
      expect(await uploads(who, shared, true)).toBe(false);
      expect(await removes(who, shared)).toBe(false);
    },
  );

  it("an assigned team member cannot move one into their project", async () => {
    expect(await moves("team", mine, inProject("mine.png"))).toBe(false);
    expect(await exists(mine)).toBe(true);
  });

  it("an administrator can remove one", async () => {
    expect(await removes("admin", unreferenced)).toBe(true);
  });

  it("claiming is for the database owner only", async () => {
    const { rows } = await withPg((pg) =>
      pg.query(
        `select r as role,
                has_schema_privilege(r, 'private', 'usage') as schema,
                has_function_privilege(r, 'private.claim_legacy_media()', 'execute') as run
           from unnest(array['anon', 'authenticated', 'service_role']) r`,
      ),
    );
    for (const row of rows) {
      expect(row, row.role).toMatchObject({ schema: false, run: false });
    }
  });
});
