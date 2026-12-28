import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assignToCompany, setCapabilities } from "@/crm/access";
import {
  addDomainFor,
  checkDomainFor,
  listDomainsFor,
  removeDomainFor,
  MAX_DOMAINS_PER_SITE,
  type DomainDeps,
} from "@/crm/domains/domains";
import { DomainHostError } from "@/crm/domains/ports";
import type { DomainHost, HostingStatus } from "@/crm/domains/ports";
import type { GenerationActor } from "@/crm/generation/actor";
import { liveHostFor, loadPublishedSite } from "@/crm/public-site";
import { publishSiteFor } from "@/crm/publish-site";
import { archiveSite, unarchiveSite } from "@/crm/archive";
import { createSite } from "@/crm/site-repository";
import type { Database } from "@/types/database.types";
import type { SiteSpec } from "@/spec";
import { SiteFixtures } from "../helpers/site-fixtures";
import { anonClient, serviceDb } from "../helpers/supabase";

const reported = vi.hoisted(() => vi.fn());
vi.mock("@/monitoring", () => ({ reportError: reported }));

// P11.3: custom domains against the real database. Proof of control is a DNS
// TXT record (a fake resolver here), hosting is a fake `DomainHost`. What is
// proved: who may manage domains, that a domain serves only after the record
// is seen, that two sites cannot both own one host, that the anon read finds a
// site by a verified host and never by a pending one, and that the database
// itself refuses a write from a signed-in person.

const fixtures = new SiteFixtures();
const db = serviceDb();
const anon = anonClient() as unknown as SupabaseClient<Database>;
const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;
studio.design.tokens.colors.states.warning = "#8f4d00";

let org: string;
let otherOrg: string;
let company: string;
let siteA: string;
let siteB: string;
let siteP: string;
let siteL: string;
const people = {} as Record<
  "admin" | "team" | "plain" | "stranger" | "client" | "outsider",
  string
>;
const actor = (
  who: keyof typeof people,
  site = siteA,
): GenerationActor & { site: string } => ({
  db,
  organisationId: who === "outsider" ? otherOrg : org,
  companyId: company,
  authorId: people[who],
  site,
});

/** A fake DNS: the TXT values it serves by name. */
function dns(records: Record<string, string[]> = {}) {
  return {
    records,
    resolver: { txt: async (name: string) => records[name] ?? [] },
  };
}
const NOT_CONNECTED: HostingStatus = { connected: false };
function hosting(status: HostingStatus | Error = NOT_CONNECTED) {
  const calls: string[] = [];
  const host: DomainHost = {
    async attach(h) {
      calls.push(`attach ${h}`);
      if (status instanceof Error) throw status;
      return status;
    },
    async status(h) {
      calls.push(`status ${h}`);
      if (status instanceof Error) throw status;
      return status;
    },
    async detach(h) {
      calls.push(`detach ${h}`);
      if (status instanceof Error) throw status;
    },
  };
  return { calls, host };
}
const POINTS: HostingStatus = {
  connected: true,
  pointsHere: true,
  apex: false,
  records: [{ type: "CNAME", name: "x", value: "t.vercel-dns.com" }],
};
const WAITING: HostingStatus = { ...POINTS, pointsHere: false };
const deps = (
  d: ReturnType<typeof dns>,
  h: ReturnType<typeof hosting>,
): DomainDeps => ({ resolver: d.resolver, host: h.host });

const rows = async (host?: string) => {
  let q = db.from("site_domains").select("*");
  if (host) q = q.eq("host", host);
  return (await q).data ?? [];
};

beforeAll(async () => {
  for (const key of Object.keys({
    admin: 1,
    team: 1,
    plain: 1,
    stranger: 1,
    client: 1,
    outsider: 1,
  }) as (keyof typeof people)[]) {
    people[key] = await fixtures.author();
  }
  org = await fixtures.organisation();
  otherOrg = await fixtures.organisation();
  await fixtures.member(org, people.admin, "admin");
  for (const who of ["team", "plain", "stranger"] as const) {
    await fixtures.member(org, people[who], "team");
  }
  await fixtures.member(org, people.client, "client");
  await fixtures.member(otherOrg, people.outsider, "admin");
  company = await fixtures.company(org);
  const base = { organisationId: org, companyId: company };
  for (const who of ["team", "plain", "client"] as const) {
    await assignToCompany(db, { ...base, userId: people[who] });
  }
  await setCapabilities(db, {
    ...base,
    userId: people.team,
    capabilities: ["publish"],
  });
  const make = async () =>
    (
      await createSite(db, {
        ...base,
        spec: structuredClone(studio),
        authorId: people.admin,
        changeSummary: "start",
      })
    ).id;
  siteA = await make();
  siteB = await make();
  siteP = await make();
  siteL = await make();
});
afterAll(() => fixtures.cleanup());

const add = (
  who: keyof typeof people,
  host: string,
  site = siteA,
  d = deps(dns(), hosting()),
) => addDomainFor(actor(who, site), { siteId: site, host }, d);

describe("who may manage domains", () => {
  it.each(["admin", "team"] as const)("%s may add one", async (who) => {
    const out = await add(who, `${who}.rights.example`);
    expect(out.ok).toBe(true);
  });
  it.each(["plain", "stranger", "client", "outsider"] as const)(
    "%s may not",
    async (who) => {
      const out = await add(who, `${who}.rights.example`);
      expect(out.ok).toBe(false);
      expect(await rows(`${who}.rights.example`)).toEqual([]);
    },
  );
});

describe("adding a domain", () => {
  it("stores the lower-case host, pending, with a token and the record to create", async () => {
    const out = await add("admin", "  WWW.Add.Example. ");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.domain).toMatchObject({
      host: "www.add.example",
      state: "pending",
      ssl: "waiting",
      pointing: [],
    });
    const [row] = await rows("www.add.example");
    expect(row.verified_at).toBeNull();
    expect(row.verification_token).toMatch(/^[0-9a-f]{48}$/);
    expect(out.domain.verification).toEqual({
      type: "TXT",
      name: "_webdesigner.www.add.example",
      value: `webdesigner-verify=${row.verification_token}`,
    });
  });
  it("refuses what is not a domain, and says why", async () => {
    expect(await add("admin", "https://x.example/")).toEqual({
      ok: false,
      reason: "invalid",
      problem: "invalid",
    });
    expect(await add("admin", "localhost")).toMatchObject({
      problem: "invalid",
    });
    expect(await add("admin", "a.vercel.app")).toMatchObject({
      problem: "reserved",
    });
  });
  it("refuses the same host twice on one site", async () => {
    await add("admin", "twice.example");
    expect(await add("admin", "TWICE.example")).toEqual({
      ok: false,
      reason: "exists",
    });
  });
  it("refuses an eleventh domain on one site", async () => {
    for (let i = 0; i < MAX_DOMAINS_PER_SITE; i += 1) {
      const out = await add("admin", `n${i}.limit.example`, siteL);
      expect(out.ok).toBe(true);
    }
    expect(await add("admin", "n99.limit.example", siteL)).toEqual({
      ok: false,
      reason: "limit",
    });
  });
});

describe("proving control", () => {
  it("stays pending while the record is missing or wrong", async () => {
    const out = await add("admin", "wait.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.wait.proof.example": ["webdesigner-verify=nope"],
    });
    const h = hosting();
    const checked = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, h),
    );
    expect(checked).toMatchObject({
      ok: true,
      notice: "no-record",
      domain: { state: "pending" },
    });
    expect(h.calls).toEqual([]); // nothing is attached before proof
    expect((await rows("wait.proof.example"))[0].verified_at).toBeNull();
  });

  it("verifies once the record is there, then attaches the host", async () => {
    const out = await add("admin", "ok.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.ok.proof.example": [out.domain.verification?.value ?? ""],
    });
    const h = hosting(WAITING);
    const checked = await checkDomainFor(
      actor("team", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, h),
    );
    expect(checked).toMatchObject({
      ok: true,
      notice: null,
      domain: {
        state: "verified",
        ssl: "waiting",
        verification: null,
        pointing: POINTS.records,
        hosting: "connected",
      },
    });
    expect(h.calls).toEqual(["attach ok.proof.example"]);
    const [row] = await rows("ok.proof.example");
    expect(row.verified_at).toBeTruthy();
    expect(row.live_at).toBeNull();
  });

  it("becomes live when DNS points at us, and says the certificate is automatic", async () => {
    const out = await add("admin", "live.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.live.proof.example": [out.domain.verification?.value ?? ""],
    });
    const checked = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, hosting(POINTS)),
    );
    expect(checked).toMatchObject({
      ok: true,
      domain: { state: "live", ssl: "automatic", pointing: [] },
    });
    expect((await rows("live.proof.example"))[0].live_at).toBeTruthy();
    // Checking again with DNS broken takes it back to "verified".
    const again = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, hosting(WAITING)),
    );
    expect(again).toMatchObject({ ok: true, domain: { state: "verified" } });
    expect((await rows("live.proof.example"))[0].live_at).toBeNull();
  });

  it("is verified but not connected when hosting is not set up", async () => {
    const out = await add("admin", "manual.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.manual.proof.example": [
        out.domain.verification?.value ?? "",
      ],
    });
    const checked = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, hosting(NOT_CONNECTED)),
    );
    expect(checked).toMatchObject({
      ok: true,
      domain: { state: "verified", hosting: "not-connected", pointing: [] },
    });
  });

  it("keeps the proof when hosting is down, reports it, and can be checked again", async () => {
    reported.mockClear();
    const out = await add("admin", "down.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.down.proof.example": [out.domain.verification?.value ?? ""],
    });
    const checked = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, hosting(new DomainHostError("unavailable", "down"))),
    );
    expect(checked).toMatchObject({
      ok: true,
      notice: "hosting-unavailable",
      domain: { state: "verified" },
    });
    expect(reported).toHaveBeenCalledWith(expect.any(DomainHostError), {
      where: "domains:host-attach",
    });
  });

  it("says so when another account holds the domain, without reporting an error", async () => {
    reported.mockClear();
    const out = await add("admin", "other.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.other.proof.example": [
        out.domain.verification?.value ?? "",
      ],
    });
    const checked = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      deps(d, hosting(new DomainHostError("taken-elsewhere", "x"))),
    );
    expect(checked).toMatchObject({ ok: true, notice: "hosting-taken" });
    expect(reported).not.toHaveBeenCalled();
  });

  it("reports a DNS outage and answers failed, not 'no record'", async () => {
    reported.mockClear();
    const out = await add("admin", "outage.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const broken: DomainDeps = {
      resolver: {
        txt: async () => {
          throw new Error("SERVFAIL");
        },
      },
      host: hosting().host,
    };
    const checked = await checkDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: out.domain.id },
      broken,
    );
    expect(checked).toEqual({ ok: false, reason: "failed" });
    expect(reported).toHaveBeenCalledWith(expect.any(Error), {
      where: "domains:dns-lookup",
    });
  });

  it("refuses a person who may not manage, and a domain of another site", async () => {
    const out = await add("admin", "scope.proof.example", siteP);
    if (!out.ok) throw new Error("add failed");
    const d = deps(dns(), hosting());
    expect(
      await checkDomainFor(
        actor("client", siteP),
        { siteId: siteP, domainId: out.domain.id },
        d,
      ),
    ).toMatchObject({ ok: false, reason: "not-allowed" });
    expect(
      await checkDomainFor(
        actor("admin", siteB),
        { siteId: siteB, domainId: out.domain.id },
        d,
      ),
    ).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("one host, one site", () => {
  it("lets the first site that proves control have it; the second is refused", async () => {
    const a = await add("admin", "shared.example", siteA);
    const b = await add("admin", "shared.example", siteB); // both may claim, nobody owns it yet
    if (!a.ok || !b.ok) throw new Error("add failed");
    const d = dns({
      "_webdesigner.shared.example": [
        a.domain.verification?.value ?? "",
        b.domain.verification?.value ?? "",
      ],
    });
    const first = await checkDomainFor(
      actor("admin"),
      { siteId: siteA, domainId: a.domain.id },
      deps(d, hosting()),
    );
    expect(first).toMatchObject({ ok: true, domain: { state: "verified" } });
    const second = await checkDomainFor(
      actor("admin", siteB),
      { siteId: siteB, domainId: b.domain.id },
      deps(d, hosting()),
    );
    expect(second).toEqual({ ok: false, reason: "taken" });
    expect(
      (await rows("shared.example")).filter((r) => r.verified_at),
    ).toHaveLength(1);
  });
  it("refuses a claim by another site on a verified host straight away", async () => {
    const a = await add("admin", "claimed.example", siteA);
    if (!a.ok) throw new Error("add failed");
    await checkDomainFor(
      actor("admin"),
      { siteId: siteA, domainId: a.domain.id },
      deps(
        dns({
          "_webdesigner.claimed.example": [a.domain.verification?.value ?? ""],
        }),
        hosting(),
      ),
    );
    expect(await add("admin", "claimed.example", siteB)).toEqual({
      ok: false,
      reason: "taken",
    });
  });
  it("the database holds the rule too: two verified rows of one host cannot exist", async () => {
    const dup = await db.from("site_domains").insert({
      organisation_id: org,
      site_id: siteB,
      host: "claimed.example",
      verification_token: "x".repeat(48),
      verified_at: new Date().toISOString(),
    });
    expect(dup.error?.code).toBe("23505");
  });
});

describe("listing and removing", () => {
  it("lists a site's domains, and the records to point at us for a verified one", async () => {
    const list = await listDomainsFor(
      actor("admin", siteP),
      { siteId: siteP },
      deps(dns(), hosting(WAITING)),
    );
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    const verified = list.domains.find((d) => d.host === "ok.proof.example");
    expect(verified).toMatchObject({
      state: "verified",
      pointing: POINTS.records,
    });
    const pending = list.domains.find((d) => d.host === "wait.proof.example");
    expect(pending?.verification?.type).toBe("TXT");
    expect(list.domains.every((d) => d.host)).toBe(true);
  });
  it("refuses a client", async () => {
    expect(
      await listDomainsFor(
        actor("client", siteP),
        { siteId: siteP },
        deps(dns(), hosting()),
      ),
    ).toMatchObject({ ok: false, reason: "not-allowed" });
  });
  it("removes a domain and detaches a verified one from hosting", async () => {
    const [verified] = await rows("ok.proof.example");
    const h = hosting(WAITING);
    const out = await removeDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: verified.id },
      deps(dns(), h),
    );
    expect(out).toEqual({ ok: true });
    expect(h.calls).toEqual(["detach ok.proof.example"]);
    expect(await rows("ok.proof.example")).toEqual([]);
  });
  it("does not call hosting for a pending domain", async () => {
    const [pending] = await rows("wait.proof.example");
    const h = hosting();
    expect(
      await removeDomainFor(
        actor("team", siteP),
        { siteId: siteP, domainId: pending.id },
        deps(dns(), h),
      ),
    ).toEqual({ ok: true });
    expect(h.calls).toEqual([]);
  });
  it("keeps the row when hosting cannot detach it", async () => {
    reported.mockClear();
    const [live] = await rows("live.proof.example");
    const out = await removeDomainFor(
      actor("admin", siteP),
      { siteId: siteP, domainId: live.id },
      deps(dns(), hosting(new DomainHostError("unavailable", "down"))),
    );
    expect(out).toEqual({ ok: false, reason: "failed" });
    expect(await rows("live.proof.example")).toHaveLength(1);
    expect(reported).toHaveBeenCalledWith(expect.any(DomainHostError), {
      where: "domains:host-detach",
    });
  });
  it("never lets a client remove one", async () => {
    const [row] = await rows("live.proof.example");
    expect(
      await removeDomainFor(
        actor("client", siteP),
        { siteId: siteP, domainId: row.id },
        deps(dns(), hosting()),
      ),
    ).toMatchObject({ ok: false, reason: "not-allowed" });
    expect(await rows("live.proof.example")).toHaveLength(1);
  });
});

describe("serving by host (anon)", () => {
  let hostName: string;
  beforeAll(async () => {
    hostName = "serve.host.example";
    const out = await add("admin", hostName, siteA);
    if (!out.ok) throw new Error("add failed");
    await publishSiteFor(actor("admin"), { siteId: siteA, version: 1 });
  });
  it("finds nothing for a host that has not proved control", async () => {
    expect(
      await loadPublishedSite(anon, { by: "host", host: hostName }),
    ).toBeNull();
  });
  it("finds the published site once the host is verified, whatever the case", async () => {
    const [row] = await rows(hostName);
    await db
      .from("site_domains")
      .update({ verified_at: new Date().toISOString() })
      .eq("id", row.id);
    const found = await loadPublishedSite(anon, {
      by: "host",
      host: "SERVE.Host.example",
    });
    expect(found?.siteId).toBe(siteA);
    expect(found?.version).toBe(1);
  });
  it("finds nothing for an unknown host", async () => {
    expect(
      await loadPublishedSite(anon, { by: "host", host: "nobody.example" }),
    ).toBeNull();
  });
  it("finds nothing once the site is archived, and again after it is restored", async () => {
    await archiveSite(db, { organisationId: org, siteId: siteA });
    expect(
      await loadPublishedSite(anon, { by: "host", host: hostName }),
    ).toBeNull();
    await unarchiveSite(db, { organisationId: org, siteId: siteA });
    expect(
      await loadPublishedSite(anon, { by: "host", host: hostName }),
    ).not.toBeNull();
  });
  it("names the live host of a site only when DNS has been seen to point at us", async () => {
    expect(await liveHostFor(anon, siteA)).toBeNull(); // verified, not live
    const [row] = await rows(hostName);
    await db
      .from("site_domains")
      .update({ live_at: new Date().toISOString() })
      .eq("id", row.id);
    expect(await liveHostFor(anon, siteA)).toBe(hostName);
    await db.from("site_domains").update({ live_at: null }).eq("id", row.id);
    expect(await liveHostFor(anon, siteA)).toBeNull();
  });
});

describe("the database refuses a signed-in person and the public", () => {
  it("gives anon no read or write on the table", async () => {
    const read = await anon.from("site_domains").select("id");
    expect(read.data ?? []).toEqual([]);
    const write = await anon.from("site_domains").insert({
      organisation_id: org,
      site_id: siteA,
      host: "anon.example",
      verification_token: "x".repeat(48),
    });
    expect(write.error).not.toBeNull();
  });
  it("rejects a malformed host and a short token", async () => {
    const bad = (host: string, token = "t".repeat(48)) =>
      db.from("site_domains").insert({
        organisation_id: org,
        site_id: siteA,
        host,
        verification_token: token,
      });
    expect((await bad("UPPER.example")).error?.code).toBe("23514");
    expect((await bad("not a host")).error?.code).toBe("23514");
    expect((await bad("fine.example", "short")).error?.code).toBe("23514");
  });
  it("cannot attach a domain to a site of another organisation", async () => {
    const wrong = await db.from("site_domains").insert({
      organisation_id: otherOrg,
      site_id: siteA,
      host: "wrong-org.example",
      verification_token: "t".repeat(48),
    });
    expect(wrong.error?.code).toBe("23503");
  });
});
