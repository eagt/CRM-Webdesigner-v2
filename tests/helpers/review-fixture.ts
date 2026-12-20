import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assignToCompany } from "@/crm/access";
import type { Viewer } from "@/crm/portal/viewer";
import { createSite, saveSite } from "@/crm/site-repository";
import { SiteFixtures } from "./site-fixtures";
import { serviceClient, serviceDb, supabaseConfig } from "./supabase";

/**
 * People, organisations, a company and a site for the Phase 6 integration
 * tests (comments, notes, review, activity): an administrator, a team member
 * and a client on the company, a team member who is not, a client who is not,
 * and the administrator of another organisation. Each is a real account that
 * has signed in, so a test can act through PostgREST with their own session
 * (`sessions`, the policies) or through the app's functions (`viewers`).
 */
export type ReviewPerson =
  "admin" | "team" | "teamOff" | "client" | "clientOff" | "outsider";

export class ReviewFixture {
  readonly fixtures = new SiteFixtures();
  readonly db = serviceDb();
  readonly ids = {} as Record<ReviewPerson, string>;
  readonly sessions = {} as Record<ReviewPerson, SupabaseClient>;
  readonly viewers = {} as Record<ReviewPerson, Viewer>;
  org!: string;
  otherOrg!: string;
  /** Team and client are assigned. */
  company!: string;
  /** Nobody but the administrator. */
  companyOff!: string;
  companyOther!: string;
  site!: string;
  siteOff!: string;
  siteOther!: string;
  /** A section id of the site's current version, and the page it is on. */
  sectionId!: string;
  pageSlug!: string;
  latestVersion = 1;
  private readonly accounts: string[] = [];

  async setUp(spec: { versions?: number } = {}): Promise<void> {
    const run = randomUUID().slice(0, 8);
    const admin = serviceClient();
    const password = "review-test-password-1";
    for (const key of [
      "admin",
      "team",
      "teamOff",
      "client",
      "clientOff",
      "outsider",
    ] as ReviewPerson[]) {
      const email = `p6-${key}-${run}@example.test`;
      const made = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (made.error) throw made.error;
      this.ids[key] = made.data.user.id;
      this.accounts.push(made.data.user.id);
      const { apiUrl, publishableKey } = supabaseConfig();
      const session = createClient(apiUrl, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signedIn = await session.auth.signInWithPassword({
        email,
        password,
      });
      if (signedIn.error) throw signedIn.error;
      this.sessions[key] = session;
    }
    this.org = await this.fixtures.organisation();
    this.otherOrg = await this.fixtures.organisation();
    const roles: Record<ReviewPerson, "admin" | "team" | "client"> = {
      admin: "admin",
      team: "team",
      teamOff: "team",
      client: "client",
      clientOff: "client",
      outsider: "admin",
    };
    for (const key of Object.keys(roles) as ReviewPerson[]) {
      await this.fixtures.member(
        key === "outsider" ? this.otherOrg : this.org,
        this.ids[key],
        roles[key],
      );
      this.viewers[key] = {
        db: this.db,
        organisationId: key === "outsider" ? this.otherOrg : this.org,
        userId: this.ids[key],
        role: roles[key],
      };
    }
    this.company = await this.fixtures.company(this.org);
    this.companyOff = await this.fixtures.company(this.org);
    this.companyOther = await this.fixtures.company(this.otherOrg);
    for (const key of ["team", "client"] as const) {
      await assignToCompany(this.db, {
        organisationId: this.org,
        companyId: this.company,
        userId: this.ids[key],
      });
    }
    const studio: unknown = JSON.parse(
      readFileSync(
        join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
        "utf8",
      ),
    );
    const make = async (organisationId: string, companyId: string) =>
      createSite(this.db, {
        organisationId,
        companyId,
        authorId: this.ids.admin,
        spec: structuredClone(studio),
        changeSummary: "Version 1",
      });
    const first = await make(this.org, this.company);
    this.site = first.id;
    let current = first.current;
    for (let v = 2; v <= (spec.versions ?? 1); v++) {
      current = await saveSite(this.db, {
        organisationId: this.org,
        siteId: this.site,
        baseVersion: v - 1,
        spec: current.spec,
        authorId: this.ids.admin,
        changeSummary: `Version ${v}`,
      });
    }
    this.latestVersion = spec.versions ?? 1;
    this.siteOff = (await make(this.org, this.companyOff)).id;
    // The other organisation's site is written by its own administrator.
    this.siteOther = (
      await createSite(this.db, {
        organisationId: this.otherOrg,
        companyId: this.companyOther,
        authorId: this.ids.outsider,
        spec: structuredClone(studio),
        changeSummary: "Version 1",
      })
    ).id;
    const page = current.spec.pages.find((p) => p.sections.length > 0);
    if (!page) throw new Error("the fixture site has no section");
    this.sectionId = page.sections[0].id;
    this.pageSlug = page.slug;
  }

  async tearDown(): Promise<void> {
    await this.fixtures.cleanup();
    const admin = serviceClient();
    for (const id of this.accounts) await admin.auth.admin.deleteUser(id);
  }
}
