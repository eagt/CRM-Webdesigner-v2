-- P11.3: custom domains.
--
-- A domain belongs to one site. It serves that site only after the person has
-- proved control of it with a DNS record (`verified_at`), which the server
-- checks. `live_at` says DNS was last seen pointing at our hosting, so the
-- certificate can be issued; the canonical address uses a host only then.
--
-- Two sites can both have a PENDING claim on a name (otherwise anyone could
-- block a name by claiming it first), but only one can be VERIFIED: the
-- partial unique index below. The first to prove control wins.
--
-- Writes are made by the server with `service_role`, after it has checked
-- rights, like `sites.published_version`; `authenticated` can only read, by the
-- same rule as the site, and `anon` has no table privilege. The public reads a
-- host through `published_site_by_host`, which returns what `published_site`
-- returns, for a VERIFIED host only. Additive: one table, two functions.

create table public.site_domains (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null
    references public.organisations (id) on delete restrict,
  site_id uuid not null,
  host text not null,
  -- The secret-looking value the person puts in a TXT record. Not secret (it is
  -- in public DNS) but unguessable.
  verification_token text not null,
  verified_at timestamptz,
  live_at timestamptz,
  created_at timestamptz not null default now(),
  -- The site must be in the same organisation. Deleting a site (only the
  -- erasure functions do) takes its domains with it.
  constraint site_domains_site_fkey
    foreign key (site_id, organisation_id)
    references public.sites (id, organisation_id) on delete cascade,
  constraint site_domains_host_check check (
    host = lower(host)
    and length(host) between 4 and 253
    and host ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
  ),
  constraint site_domains_token_check check (length(verification_token) >= 32),
  -- Live means verified.
  constraint site_domains_live_needs_verified check (
    live_at is null or verified_at is not null
  ),
  constraint site_domains_site_host_key unique (site_id, host)
);

create index site_domains_site_idx on public.site_domains (site_id);
create unique index site_domains_verified_host_key
  on public.site_domains (host) where verified_at is not null;

alter table public.site_domains enable row level security;

revoke all on public.site_domains from anon, authenticated;
grant select on public.site_domains to authenticated;

create policy site_domains_select on public.site_domains
  for select to authenticated
  using (
    exists (
      select 1 from public.sites s
      where s.id = site_domains.site_id
        and public.can_view_company(s.organisation_id, s.company_id)
    )
  );

-- The published site behind a verified host, as `published_site` returns it.
create function public.published_site_by_host(p_host text)
returns table (site_id uuid, organisation_id uuid, version integer, spec jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.organisation_id, v.version, v.spec
  from public.site_domains d
  join public.sites s on s.id = d.site_id
  join public.companies c on c.id = s.company_id
  join public.site_versions v
    on v.site_id = s.id and v.version = s.published_version
  where d.host = lower(p_host)
    and d.verified_at is not null
    and s.published_version is not null
    and s.archived_at is null
    and c.archived_at is null;
$$;

-- The host a site is reached at, for its canonical address: the oldest
-- verified host that DNS was last seen pointing at us. `null` when none.
create function public.site_live_host(p_site_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.host
  from public.site_domains d
  where d.site_id = p_site_id
    and d.verified_at is not null
    and d.live_at is not null
  order by d.verified_at, d.host
  limit 1;
$$;

revoke execute on function public.published_site_by_host(text) from public;
revoke execute on function public.site_live_host(uuid) from public;
grant execute on function public.published_site_by_host(text)
  to anon, authenticated;
grant execute on function public.site_live_host(uuid) to anon, authenticated;
