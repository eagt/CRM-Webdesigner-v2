-- P11.2: the public read of a published site.
--
-- The public route (`/live/<site id>`) has no signed-in person. It must read
-- only what is public, and nothing else, so it does not use `service_role` and
-- `anon` gets no table privilege. It calls this function instead: given a site
-- id it returns the spec of `sites.published_version`, or no row when that
-- pointer is null, the site is archived, or its company is archived. It
-- returns the ids and the spec, never an author, a summary, other versions or
-- review data.
--
-- `security definer` with an empty search path (all names are qualified), so it
-- reads the tables whoever calls it. Additive: one new function, no table
-- changes.

create function public.published_site(p_site_id uuid)
returns table (site_id uuid, organisation_id uuid, version integer, spec jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.organisation_id, v.version, v.spec
  from public.sites s
  join public.companies c on c.id = s.company_id
  join public.site_versions v
    on v.site_id = s.id and v.version = s.published_version
  where s.id = p_site_id
    and s.published_version is not null
    and s.archived_at is null
    and c.archived_at is null;
$$;

revoke execute on function public.published_site(uuid) from public;
grant execute on function public.published_site(uuid) to anon, authenticated;
