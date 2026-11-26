# src/crm

The agency-facing app around the sites: organisations, projects, clients, roles, review and feedback, publishing, settings, and the repository layer over Supabase.

**Principle:** access control is enforced with Supabase row-level security, not only in the UI. Every tenant-owned query carries the organisation.

**Belongs here:** server-side data access, permissions helpers, and CRM screens.

**Must not:** be imported by `spec`, `sections`, `renderer`, `export` or `ai` (enforced by lint), because those must keep working without our servers or must not know about them. Validate everything read from or written to the database with the `spec` schemas.
