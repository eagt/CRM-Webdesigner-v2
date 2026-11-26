# src/crm

The agency-facing app around the sites: organisations, projects, clients, roles, review and feedback, publishing, settings, and the repository layer over Supabase.

**Principle:** access control is enforced with Supabase row-level security, not only in the UI. Every tenant-owned query carries the organisation.

**Belongs here:** server-side data access, permissions helpers, and CRM screens.

**Must not:** be imported by `spec`, `sections`, `renderer`, `export` or `ai` (enforced by lint), because those must keep working without our servers or must not know about them. Validate everything read from or written to the database with the `spec` schemas.

## Tables (P1.5)

`organisations`, `projects`, `sites` and `site_versions` (migration `20261126133826_core_tables.sql`). What the repository layer (P1.6) must know:

- Only `service_role` can reach them today. `anon` and `authenticated` have no privileges and there are no policies until P5.3.
- `site_versions` is immutable and `ON DELETE RESTRICT` runs everywhere: never plan an update or a delete of a version, a site or a project with history.
- A site's current version is its highest `version`. Save by inserting `max(version) + 1`; `23505` means a concurrent save won.
- The database checks that `spec` is an object with a numeric `schemaVersion`, that `spec.meta.version` equals the row's `version`, and that the JSON is at most 2 MiB. Everything else is validated here: `migrateSpec` on read, `siteSpecSchema` on write.
- Every tenant-owned row carries `organisation_id`, and a child row's organisation must equal its parent's.

## Organisation settings (P1.5a)

`organisation_settings` (migration `20261126140400_organisation_settings.sql`): one row per organisation with the agency name clients see, the logo path, the email sender, a support email, `features` and `limits`. Nothing agency-specific is hard-coded in the app; read it from here.

- `organisation-settings.ts`: the Zod schema (`organisationSettingsSchema`, strict), the defaults (`DEFAULT_FEATURES`, `DEFAULT_LIMITS`), and `resolveOrganisationSettings(organisation, row)`, which fills missing keys from the defaults and validates the result. It does not touch the database, so the admin UI (P5.6) can use the schema in the browser.
- `organisation-settings-repository.ts`: `getOrganisationSettings(db, organisationId)`. A missing row gives the defaults, with the organisation's own name as the agency name. It throws `OrganisationSettingsError` with `code` `not_found`, `query_failed` or `invalid`. Pass a server-side client: today only `service_role` can read the table.
- **Adding a flag or a limit:** add the key to `featuresSchema` or `limitsSchema` and to the defaults in code, and change the SQL column default in a new migration (a test compares the two). Rows already stored take the default in code, so no data migration is needed. The database checks the structure, never the key names; the schema is the only place that knows them.
- Where the database and the schema differ, the schema is the stricter, so a valid object never fails on write. Keep it so.
- `logo_path` is a storage path under `org/<organisation_id>/`, never a URL. The upload and the storage policies are P4.4.
- Not granted yet: no `anon` or `authenticated` privileges, no policies (P5.3). No writes exist yet (P5.6).
