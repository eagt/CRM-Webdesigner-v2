import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assignToCompany, setSectionGrants } from "@/crm/access";
import type { GenerationActor } from "@/crm/generation/actor";
import { prepareUploads, type UploadTarget } from "@/crm/media/uploads";
import { createSite } from "@/crm/site-repository";
import { siteSpecSchema } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, supabaseConfig, withPg } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// X.3b: who is given a signed upload address, with real memberships,
// assignments and section grants. Uploading is for an administrator or a team
// member assigned to the company the files are for. A refusal signs nothing.

const fixtures = new SiteFixtures();
const db = serviceDb();

type Person =
  | "admin"
  | "team"
  | "limited"
  | "unassigned"
  | "client"
  | "otherClient"
  | "nobody"
  | "outsider";

let org: string;
let otherOrg: string;
let company: string;
let otherCompany: string;
let site: string;
let otherSite: string;
const people = {} as Record<Person, string>;

const actor = (who: Person, companyId = company): GenerationActor => ({
  db,
  organisationId: who === "outsider" ? otherOrg : org,
  companyId,
  authorId: people[who],
});

const request = {
  kind: "image",
  files: [{ name: "a.png", size: 8, type: "image/png" }],
};

async function prepare(who: Person, target: unknown, own = company) {
  const from = vi.spyOn(db.storage, "from");
  try {
    const outcome = await prepareUploads(
      actor(who, own),
      target as UploadTarget,
      request,
      supabaseConfig().apiUrl,
    );
    return { outcome, storageTouched: from.mock.calls.length > 0 };
  } finally {
    from.mockRestore();
  }
}

const refused = {
  outcome: { ok: false, reason: "failed" },
  storageTouched: false,
};

beforeAll(async () => {
  for (const key of [
    "admin",
    "team",
    "limited",
    "unassigned",
    "client",
    "otherClient",
    "nobody",
    "outsider",
  ] as const) {
    people[key] = await fixtures.author();
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, people.admin, "admin");
  for (const who of ["team", "limited", "unassigned"] as const) {
    await fixtures.member(org, people[who], "team");
  }
  for (const who of ["client", "otherClient"] as const) {
    await fixtures.member(org, people[who], "client");
  }
  await fixtures.member(otherOrg, people.outsider, "admin");
  company = await fixtures.company(org);
  otherCompany = await fixtures.company(org);
  for (const who of ["team", "limited", "client"] as const) {
    await assignToCompany(db, {
      organisationId: org,
      companyId: company,
      userId: people[who],
    });
  }
  await assignToCompany(db, {
    organisationId: org,
    companyId: otherCompany,
    userId: people.otherClient,
  });
  const spec = siteSpecSchema.parse(validSpec());
  const make = (companyId: string) =>
    createSite(db, {
      organisationId: org,
      companyId,
      authorId: people.admin,
      spec,
    });
  site = (await make(company)).id;
  otherSite = (await make(otherCompany)).id;
  await setSectionGrants(db, {
    organisationId: org,
    companyId: company,
    siteId: site,
    userId: people.limited,
    sectionIds: [spec.pages[0].sections[0].id],
  });
});
afterAll(() => fixtures.cleanup());

const targets = {
  "a site": () => ({ siteId: site }),
  "a company": () => ({ companyId: company }),
  "their own company": () => null,
};

describe.each(Object.keys(targets) as (keyof typeof targets)[])(
  "prepareUploads for %s",
  (kind) => {
    // A team member limited to some sections may still add media: it is
    // content, as a save from the editor treats it.
    it.each(["admin", "team", "limited"] as const)(
      "gives %s an upload address",
      async (who) => {
        const { outcome } = await prepare(who, targets[kind]());
        expect(outcome).toMatchObject({ ok: true });
      },
    );

    it.each([
      "client",
      "unassigned",
      "otherClient",
      "nobody",
      "outsider",
    ] as const)("refuses %s before touching storage", async (who) => {
      expect(await prepare(who, targets[kind]())).toEqual(refused);
    });
  },
);

describe("prepareUploads targets", () => {
  it.each(Object.keys(targets) as (keyof typeof targets)[])(
    "puts the files of %s under that company",
    async (kind) => {
      const { outcome } = await prepare("admin", targets[kind]());
      if (!outcome.ok) throw new Error("refused");
      expect(outcome.uploads[0]!.path).toMatch(
        new RegExp(`^org/${org}/company/${company}/`),
      );
    },
  );

  it("takes the company from the site, not from the actor", async () => {
    const { outcome } = await prepare("admin", { siteId: otherSite }, company);
    if (!outcome.ok) throw new Error("refused");
    expect(outcome.uploads[0]!.path).toMatch(
      new RegExp(`^org/${org}/company/${otherCompany}/`),
    );
  });

  it("refuses a team member a site of a company they are not on", async () => {
    expect(await prepare("team", { siteId: otherSite })).toEqual(refused);
  });

  it("refuses a team member a company they are not on, whatever their own company is", async () => {
    expect(await prepare("team", { companyId: otherCompany })).toEqual(refused);
  });

  it("checks the actor's own company when no target is named", async () => {
    expect(await prepare("team", null, otherCompany)).toEqual(refused);
  });

  it.each([
    ["no such site", { siteId: "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f" }],
    ["no such company", { companyId: "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f" }],
    ["a malformed id", { siteId: "nope" }],
    ["an empty object", {}],
    ["a string", "site"],
    ["undefined", undefined],
  ])("refuses %s, even to an administrator", async (_label, target) => {
    expect(await prepare("admin", target)).toEqual(refused);
  });

  it("refuses an archived site, even to an administrator", async () => {
    await withPg((pg) =>
      pg.query("update public.sites set archived_at = now() where id = $1", [
        otherSite,
      ]),
    );
    expect(await prepare("admin", { siteId: otherSite })).toEqual(refused);
  });

  it("refuses an archived company, even to an administrator", async () => {
    await withPg((pg) =>
      pg.query(
        "update public.companies set archived_at = now() where id = $1",
        [otherCompany],
      ),
    );
    expect(await prepare("admin", { companyId: otherCompany })).toEqual(
      refused,
    );
  });
});
