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
