import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { withPg } from "./supabase";

/** Organisation #1, created by `supabase/seed.sql`. */
export const AGENCY_ID = "00000000-0000-4000-8000-000000000001";

/**
 * Data for tests that go through the API (the repository in `src/crm`), where
 * the writes are committed: a transaction that is rolled back cannot be used
 * over HTTP.
 *
 * `site_versions` rows can never be deleted, so a test cannot clean up with
 * `delete`. `cleanup()` removes what the test created in one transaction, as
 * the table owner, with the immutability trigger switched off inside that
 * transaction only (`ALTER TABLE ... DISABLE TRIGGER` is transactional, so the
 * trigger is on again the moment it commits, and a failure rolls everything
 * back). This is a test-only door on a local database; it is not available to
 * `service_role` or any app code, and it only deletes rows listed here.
 *
 * Why clean up at all: other files assert a freshly reset database (no
 * `auth.users`, organisation #1 the only organisation), and file order is not
 * fixed. Call `cleanup()` in `afterAll`.
 */
export class SiteFixtures {
  private orgs: string[] = [];
  private companies: string[] = [];
  private users: string[] = [];
  private settings: string[] = [];

  /** A new organisation (name only). */
  async organisation(): Promise<string> {
    const id = randomUUID();
    await withPg((db) =>
      db.query("insert into public.organisations (id, name) values ($1, $2)", [
        id,
        "Test organisation",
      ]),
    );
    this.orgs.push(id);
    return id;
  }

  /**
   * A settings row for an organisation of this test, with some limits changed
   * (the rest take the column defaults). For limit tests, which must not touch
   * organisation #1's.
   */
  async limits(
    organisationId: string,
    limits: Record<string, number>,
  ): Promise<void> {
    await withPg(async (db) => {
      await db.query(
        "insert into public.organisation_settings (organisation_id, agency_name) values ($1, 'Test agency')",
        [organisationId],
      );
      await db.query(
        "update public.organisation_settings set limits = limits || $2::jsonb where organisation_id = $1",
        [organisationId, JSON.stringify(limits)],
      );
    });
    this.settings.push(organisationId);
  }

  /** A person's membership in an organisation of this test, removed by `cleanup()`. */
  async member(
    organisationId: string,
    userId: string,
    role: "admin" | "team" | "client",
  ): Promise<void> {
    await withPg((db) =>
      db.query(
        "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, $3)",
        [organisationId, userId, role],
      ),
    );
  }

  /** A new company, in organisation #1 unless another organisation is given. */
  async company(organisationId: string = AGENCY_ID): Promise<string> {
    const id = randomUUID();
    await withPg((db) =>
      db.query(
        "insert into public.companies (id, organisation_id, name) values ($1, $2, $3)",
        [id, organisationId, "Test company"],
      ),
    );
    this.companies.push(id);
    return id;
  }

  /** A new auth user, to be the author of versions. */
  async author(): Promise<string> {
    const id = randomUUID();
    await withPg((db) =>
      db.query("insert into auth.users (id) values ($1)", [id]),
    );
    this.users.push(id);
    return id;
  }

  /**
   * A site with the given versions inserted straight into the table, so a test
   * can store what the repository would never write (a spec that is invalid or
   * from a newer schema).
   */
  async rawSite(input: {
    organisationId?: string;
    companyId: string;
    authorId: string;
    versions: { version: number; spec: unknown }[];
  }): Promise<string> {
    const organisationId = input.organisationId ?? AGENCY_ID;
    const siteId = randomUUID();
    await withPg(async (db) => {
      await db.query(
        "insert into public.sites (id, organisation_id, company_id) values ($1, $2, $3)",
        [siteId, organisationId, input.companyId],
      );
      for (const { version, spec } of input.versions) {
        await db.query(
          `insert into public.site_versions
             (organisation_id, site_id, version, spec, author_id)
           values ($1, $2, $3, $4::jsonb, $5)`,
          [
            organisationId,
            siteId,
            version,
            JSON.stringify(spec),
            input.authorId,
          ],
        );
      }
    });
    return siteId;
  }

  /** Removes everything created through this object, and nothing else. */
  async cleanup(): Promise<void> {
    if (
      !this.orgs.length &&
      !this.companies.length &&
      !this.users.length &&
      !this.settings.length
    )
      return;
    await withPg(async (db: Client) => {
      await db.query("begin");
      try {
        await db.query(
          "alter table public.site_versions disable trigger site_versions_immutable_row",
        );
        // Review comments (P6.2) cannot be deleted by anyone; the trigger is
        // off for this transaction only, like the one on `site_versions`.
        await db.query(
          "alter table public.review_comments disable trigger review_comments_resolve_only",
        );
        await db.query(
          "delete from public.review_comments where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])",
          [this.companies, this.orgs],
        );
        await db.query(
          "alter table public.review_comments enable trigger review_comments_resolve_only",
        );
        // Text edits (P11.5): same door.
        await db.query(
          "alter table public.text_edits disable trigger text_edits_decide_only",
        );
        await db.query(
          "delete from public.text_edits where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])",
          [this.companies, this.orgs],
        );
        await db.query(
          "alter table public.text_edits enable trigger text_edits_decide_only",
        );
        // Review steps (P6.4): same door.
        await db.query(
          "alter table public.review_events disable trigger review_events_immutable_row",
        );
        await db.query(
          "delete from public.review_events where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])",
          [this.companies, this.orgs],
        );
        await db.query(
          "alter table public.review_events enable trigger review_events_immutable_row",
        );
        // Export steps and audit rows (P9.8): same door.
        await db.query(
          "alter table public.export_events disable trigger export_events_immutable_row",
        );
        await db.query(
          "delete from public.export_events where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])",
          [this.companies, this.orgs],
        );
        await db.query(
          "alter table public.export_events enable trigger export_events_immutable_row",
        );
        // Company notes (P6.3): same door.
        await db.query(
          "alter table public.company_notes disable trigger company_notes_immutable_row",
        );
        await db.query(
          "delete from public.company_notes where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])",
          [this.companies, this.orgs],
        );
        await db.query(
          "alter table public.company_notes enable trigger company_notes_immutable_row",
        );
        // The usage log refers to sites and companies; it has no delete grant,
        // so this is the only way it is ever removed.
        await db.query(
          "delete from public.ai_usage where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])",
          [this.companies, this.orgs],
        );
        // Access rows (P5.2) refer to companies, sites and memberships.
        for (const table of [
          "section_grants",
          "capability_grants",
          "company_assignments",
        ]) {
          await db.query(
            `delete from public.${table} where company_id = any($1::uuid[]) or organisation_id = any($2::uuid[])`,
            [this.companies, this.orgs],
          );
        }
        await db.query(
          "delete from public.memberships where organisation_id = any($1::uuid[]) or user_id = any($2::uuid[])",
          [this.orgs, this.users],
        );
        await db.query(
          "delete from public.ai_provider_settings where organisation_id = any($1::uuid[])",
          [this.orgs],
        );
        await db.query(
          "delete from public.organisation_settings where organisation_id = any($1::uuid[])",
          [this.settings],
        );
        const sites = `select id from public.sites where company_id = any($1::uuid[])`;
        await db.query(
          `delete from public.site_versions where site_id in (${sites})`,
          [this.companies],
        );
        await db.query(
          "delete from public.sites where company_id = any($1::uuid[])",
          [this.companies],
        );
        await db.query(
          "delete from public.companies where id = any($1::uuid[])",
          [this.companies],
        );
        await db.query(
          "delete from public.organisations where id = any($1::uuid[])",
          [this.orgs],
        );
        await db.query("delete from auth.users where id = any($1::uuid[])", [
          this.users,
        ]);
        await db.query(
          "alter table public.site_versions enable trigger site_versions_immutable_row",
        );
        await db.query("commit");
      } catch (error) {
        await db.query("rollback");
        throw error;
      }
    });
    this.orgs = [];
    this.companies = [];
    this.users = [];
    this.settings = [];
  }
}
