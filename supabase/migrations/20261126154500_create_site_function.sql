-- P1.6: create_site(): a site and its version 1 in one transaction.
--
-- The REST API cannot span two inserts, and the schema allows a site with no
-- versions, so creating a site from the application as two calls could leave a
-- site that cannot be opened. This function inserts the `sites` row and its
-- version 1 in one transaction (a function call runs as one
-- transaction): both rows exist or neither does.
--
-- The caller (the repository in src/crm) generates the site id, because the
-- spec carries it as `meta.id` and the spec must be complete before it is
-- stored. The caller also validates the spec with `siteSpecSchema`; the
-- database only applies the checks the table already has (an object, a numeric
-- `schemaVersion`, `meta.version` equal to the row's version, at most 2 MiB).
-- Version 1 is fixed here, so a spec whose `meta.version` is not 1 is refused
-- by `site_versions_spec_shape` (23514).
--
-- Returns the time version 1 was created. Both rows get the same value
-- (`now()` is the transaction's start), so it is also the site's `created_at`.
--
-- `security invoker` (the default): the function has no more rights than the
-- caller. `service_role` already holds insert on `sites` and `site_versions`,
-- so nothing is elevated; the function only makes the two inserts atomic.
-- Foreign keys still refuse a project of another organisation (23503) and an
-- author that is not an auth user (23503); an existing site id gives 23505.
--
-- Who may call it: `service_role` only (server-side code with the secret
-- key). Postgres makes a new function executable by PUBLIC, and Supabase's
-- default privileges also grant it to `anon`, `authenticated` and
-- `service_role`, so all of them are revoked first and `service_role` is
-- granted explicitly (the hosted project has automatic grants off, and this
-- does not depend on either default). Signed-in users get access to sites
-- through the policies of P5.3, not through this function.

create function public.create_site(
  p_organisation_id uuid,
  p_project_id uuid,
  p_site_id uuid,
  p_spec jsonb,
  p_author_id uuid,
  p_change_summary text
)
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  v_created_at timestamptz;
begin
  insert into public.sites (id, organisation_id, project_id)
  values (p_site_id, p_organisation_id, p_project_id);

  insert into public.site_versions
    (organisation_id, site_id, version, spec, author_id, change_summary)
  values
    (p_organisation_id, p_site_id, 1, p_spec, p_author_id, p_change_summary)
  returning created_at into v_created_at;

  return v_created_at;
end;
$$;

revoke execute on function
  public.create_site(uuid, uuid, uuid, jsonb, uuid, text)
  from public, anon, authenticated, service_role;

grant execute on function
  public.create_site(uuid, uuid, uuid, jsonb, uuid, text)
  to service_role;
