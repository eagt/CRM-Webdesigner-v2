import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assignToCompany } from "@/crm/access";
import { archiveSite } from "@/crm/archive";
import { createInvite } from "@/crm/auth/invite";
import { submitClientAnswers } from "@/crm/client-questionnaire";
import { getQuestionnaireAnswers } from "@/crm/questionnaire-repository";
import { getSite } from "@/crm/site-repository";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceClient, serviceDb, withPg } from "../helpers/supabase";

// P5.9: a client sends the questionnaire answers as version 1 of the company's
// first site, and the invitation that puts them on the company. Real database
// and Auth admin API; no AI exists in this path (and the usage log proves it).

const fixtures = new SiteFixtures();
const db = serviceDb();
const auth = serviceClient();
const answers: unknown = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
    "utf8",
  ),
);

let org: string;
let otherOrg: string;
let company: string;
let companyB: string;
let admin: string;
let client: string;
let stranger: string;
const made: string[] = [];

const actor = (who: string, organisationId = org) => ({
  db,
  organisationId,
  authorId: who,
});

beforeAll(async () => {
  admin = await fixtures.author();
  client = await fixtures.author();
  stranger = await fixtures.author();
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, admin, "admin");
  await fixtures.member(org, client, "client");
  await fixtures.member(org, stranger, "client");
  company = await fixtures.company(org);
  companyB = await fixtures.company(org);
  await assignToCompany(db, {
    organisationId: org,
    companyId: company,
    userId: client,
  });
});
afterAll(async () => {
  await fixtures.cleanup();
  for (const id of made) await auth.auth.admin.deleteUser(id);
});

const usage = async () =>
  (
    await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.ai_usage where organisation_id = $1",
        [org],
      ),
    )
  ).rows[0].n as number;

describe("submitClientAnswers", () => {
  it("saves the answers as version 1, authored by the client, and calls no AI", async () => {
    const out = await submitClientAnswers(actor(client), {
      companyId: company,
      answers,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const site = await getSite(db, { organisationId: org, siteId: out.siteId });
    expect(site.current.version).toBe(1);
    const stored = await getQuestionnaireAnswers(db, {
      organisationId: org,
      siteId: out.siteId,
    });
    expect(stored.answers).toBeTruthy();
    const author = await withPg((pg) =>
      pg.query(
        "select author_id, change_summary from public.site_versions where site_id = $1",
        [out.siteId],
      ),
    );
    expect(author.rows).toEqual([
      { author_id: client, change_summary: "Created from the questionnaire" },
    ]);
    // Nothing was reserved, spent or logged.
    expect(await usage()).toBe(0);
  });

  it("answers `already_done` the second time, and writes nothing more", async () => {
    const before = await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.sites where company_id = $1",
        [company],
      ),
    );
    const out = await submitClientAnswers(actor(client), {
      companyId: company,
      answers,
    });
    expect(out).toEqual({ ok: false, code: "already_done" });
    const after = await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.sites where company_id = $1",
        [company],
      ),
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("an archived site does not count: the company can be done again", async () => {
    const sites = await withPg((pg) =>
      pg.query("select id from public.sites where company_id = $1", [company]),
    );
    await archiveSite(db, { organisationId: org, siteId: sites.rows[0].id });
    const out = await submitClientAnswers(actor(client), {
      companyId: company,
      answers,
    });
    expect(out.ok).toBe(true);
  });

  it("refuses a client who is not on the company, and another organisation's company", async () => {
    expect(
      await submitClientAnswers(actor(stranger), {
        companyId: companyB,
        answers,
      }),
    ).toEqual({
      ok: false,
      code: "not_allowed",
    });
    const foreign = await fixtures.company(otherOrg);
    expect(
      await submitClientAnswers(actor(client), { companyId: foreign, answers }),
    ).toEqual({
      ok: false,
      code: "not_found",
    });
    // A person of another organisation using this organisation's company id.
    const outsider = await fixtures.author();
    await fixtures.member(otherOrg, outsider, "client");
    expect(
      await submitClientAnswers(actor(outsider, otherOrg), {
        companyId: companyB,
        answers,
      }),
    ).toEqual({
      ok: false,
      code: "not_found",
    });
    const none = await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.sites where company_id = any($1::uuid[])",
        [[companyB, foreign]],
      ),
    );
    expect(none.rows[0].n).toBe(0);
  });

  it("lets an administrator send, and refuses invalid input before anything is written", async () => {
    expect(
      (
        await submitClientAnswers(actor(admin), {
          companyId: companyB,
          answers,
        })
      ).ok,
    ).toBe(true);
    for (const bad of [
      { companyId: "nope", answers },
      { companyId: company, answers: { business: {} } },
      { companyId: company },
      null,
    ]) {
      expect(await submitClientAnswers(actor(client), bad)).toEqual({
        ok: false,
        code: "invalid",
      });
    }
    expect(await usage()).toBe(0);
  });
});

// P3.23: an email or a phone number is needed; one is enough.
describe("submitClientAnswers: a way to get in touch", () => {
  const minimal = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/questionnaire/minimal.json"),
      "utf8",
    ),
  );
  const withBusiness = (extra: Record<string, string>) => ({
    ...minimal,
    business: { ...minimal.business, ...extra },
  });

  it("refuses answers with neither (a location is not one) and writes nothing; a phone number alone passes", async () => {
    const companyC = await fixtures.company(org);
    const send = (sent: unknown) =>
      submitClientAnswers(actor(admin), { companyId: companyC, answers: sent });
    const sites = async () =>
      (
        await withPg((pg) =>
          pg.query(
            "select count(*)::int as n from public.sites where company_id = $1",
            [companyC],
          ),
        )
      ).rows[0].n as number;

    for (const refused of [minimal, withBusiness({ location: "Bristol" })]) {
      expect(await send(refused)).toEqual({ ok: false, code: "invalid" });
    }
    expect(await sites()).toBe(0);
    const out = await send(withBusiness({ phone: "+44 117 496 0123" }));
    expect(out.ok).toBe(true);
    expect(await sites()).toBe(1);
  });
});

describe("an invitation that carries a company", () => {
  const inviter = () => ({ id: admin, email: "boss@example.test" });
  const email = () => `p59-${randomUUID().slice(0, 8)}@example.test`;

  async function accountOf(address: string) {
    const { data } = await auth.auth.admin.listUsers({ perPage: 200 });
    return data.users.find((u) => u.email === address);
  }

  it("puts a client on the company and sends the link to its questionnaire", async () => {
    const address = email();
    const company2 = await fixtures.company(org);
    const out = await createInvite(db, inviter(), {
      email: address,
      role: "client",
      companyId: company2,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const query = new URL(out.path, "http://localhost").searchParams;
    expect(query.get("type")).toBe("invite");
    expect(query.get("next")).toBe(`/companies/${company2}/questionnaire`);
    const account = await accountOf(address);
    made.push(account!.id);
    const rows = await withPg((pg) =>
      pg.query(
        "select a.user_id, m.role, a.assigned_by from public.company_assignments a join public.memberships m on m.user_id = a.user_id and m.organisation_id = a.organisation_id where a.company_id = $1",
        [company2],
      ),
    );
    expect(rows.rows).toEqual([
      { user_id: account!.id, role: "client", assigned_by: admin },
    ]);
    await withPg((pg) =>
      pg.query("delete from public.company_assignments where user_id = $1", [
        account!.id,
      ]),
    );
    await withPg((pg) =>
      pg.query("delete from public.memberships where user_id = $1", [
        account!.id,
      ]),
    );
  });

  it("reissuing a waiting invitation gives a new link for the same company", async () => {
    const address = email();
    const company3 = await fixtures.company(org);
    const first = await createInvite(db, inviter(), {
      email: address,
      role: "client",
      companyId: company3,
    });
    expect(first.ok).toBe(true);
    const again = await createInvite(db, inviter(), {
      email: address,
      role: "client",
      companyId: company3,
    });
    expect(again).toMatchObject({ ok: true, reissued: true });
    if (again.ok)
      expect(again.path).toContain(
        encodeURIComponent(`/companies/${company3}/questionnaire`),
      );
    const account = await accountOf(address);
    made.push(account!.id);
    await withPg((pg) =>
      pg.query("delete from public.company_assignments where user_id = $1", [
        account!.id,
      ]),
    );
    await withPg((pg) =>
      pg.query("delete from public.memberships where user_id = $1", [
        account!.id,
      ]),
    );
  });

  it("without a company nothing changes: no assignment, no next", async () => {
    const address = email();
    const out = await createInvite(db, inviter(), {
      email: address,
      role: "client",
      companyId: "",
    });
    expect(out.ok).toBe(true);
    if (out.ok)
      expect(
        new URL(out.path, "http://localhost").searchParams.has("next"),
      ).toBe(false);
    const account = await accountOf(address);
    made.push(account!.id);
    await withPg((pg) =>
      pg.query("delete from public.memberships where user_id = $1", [
        account!.id,
      ]),
    );
  });

  it("refuses a company for anyone but a client, a company that is not this organisation's, and an archived one, leaving no account behind", async () => {
    const before = (await auth.auth.admin.listUsers({ perPage: 200 })).data
      .users.length;
    const foreign = await fixtures.company(otherOrg);
    const archived = await fixtures.company(org);
    await withPg((pg) =>
      pg.query(
        "update public.companies set archived_at = now() where id = $1",
        [archived],
      ),
    );
    const attempts = [
      { role: "team", companyId: company },
      { role: "client", companyId: foreign },
      { role: "client", companyId: archived },
      { role: "client", companyId: randomUUID() },
    ];
    for (const attempt of attempts) {
      const out = await createInvite(db, inviter(), {
        email: email(),
        ...attempt,
      });
      expect(out, JSON.stringify(attempt)).toEqual({
        ok: false,
        code: "invalid",
      });
    }
    expect(
      (await auth.auth.admin.listUsers({ perPage: 200 })).data.users.length,
    ).toBe(before);
  });
});
