-- P1.5: organisations, projects, sites, site_versions.
--
-- Tenancy (docs/tasks.md): built for one agency, ready for several. Every
-- table except `organisations` carries a non-null `organisation_id`, and the
-- composite foreign keys below make the database refuse a row whose parent
-- belongs to a different organisation.
--
-- Access: deliberately NOT granted yet. RLS is on for every table (P0.4) and
-- there are no policies, and `anon` and `authenticated` have no table
-- privileges at all, so only `service_role` (server-side code) can reach
-- these tables. The real policies per role belong to P5.3, the memberships
-- they check to P5.2. Granting explicitly also matches the hosted project,
-- which has "Grant API access to new tables automatically" switched off.
--
-- History is never deleted: every foreign key is ON DELETE RESTRICT, so a
-- project or site that has versions cannot be deleted by accident, and
-- `site_versions` rows cannot be updated or deleted by any role.

-- ---------------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------------

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  constraint organisations_name_not_blank check (btrim(name) <> '')
);

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null
    references public.organisations (id) on delete restrict,
  name text not null,
  created_at timestamptz not null default now(),
  constraint projects_name_not_blank check (btrim(name) <> ''),
  -- Target of the composite foreign key from `sites`.
  constraint projects_id_organisation_id_key unique (id, organisation_id)
);

create index projects_organisation_id_idx on public.projects (organisation_id);

-- ---------------------------------------------------------------------------
-- sites
-- ---------------------------------------------------------------------------

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null
    references public.organisations (id) on delete restrict,
  project_id uuid not null,
  created_at timestamptz not null default now(),
  -- The project must belong to the same organisation as the site.
  constraint sites_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  -- Target of the composite foreign key from `site_versions`.
  constraint sites_id_organisation_id_key unique (id, organisation_id)
);

create index sites_organisation_id_idx on public.sites (organisation_id);
create index sites_project_id_idx on public.sites (project_id, organisation_id);

-- ---------------------------------------------------------------------------
-- site_versions: immutable. One row per saved version of a site, holding the
-- full spec snapshot. A site's current version is its highest `version`: no
-- pointer column, so nothing can disagree with the history. The unique
-- (site_id, version) also lets the repository (P1.6) save with an optimistic
-- check: two writers of the same next number cannot both succeed.
--
-- The database guards only the basics of the JSON. Full validation
-- (`siteSpecSchema`, `migrateSpec`) happens in the repository layer.
-- ---------------------------------------------------------------------------

create table public.site_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null
    references public.organisations (id) on delete restrict,
  site_id uuid not null,
  -- 1, 2, 3 ... per site. Equals `spec.meta.version` (checked below).
  version integer not null,
  spec jsonb not null,
  -- Not null: a null author could not be made not-null again later. Users who
  -- authored a version cannot be deleted from auth (RESTRICT); deactivate
  -- them instead.
  author_id uuid not null references auth.users (id) on delete restrict,
  change_summary text not null default '',
  created_at timestamptz not null default now(),
  constraint site_versions_site_same_organisation_fkey
    foreign key (site_id, organisation_id)
    references public.sites (id, organisation_id) on delete restrict,
  constraint site_versions_site_id_version_key unique (site_id, version),
  constraint site_versions_version_positive check (version >= 1),
  constraint site_versions_change_summary_length
    check (char_length(change_summary) <= 500),
  -- Small guards only: an object, a numeric schemaVersion, a revision counter
  -- that matches the row, and a size cap (2 MiB of JSON text) so a bug cannot
  -- fill the 500 MB free database with one save. Raising the cap is a new
  -- migration. The coalesce matters: a missing key gives NULL, and a CHECK
  -- that evaluates to NULL passes.
  constraint site_versions_spec_shape check (
    coalesce(
      jsonb_typeof(spec) = 'object'
      and jsonb_typeof(spec -> 'schemaVersion') = 'number'
      and jsonb_typeof(spec #> '{meta,version}') = 'number'
      and (spec #>> '{meta,version}') = version::text
      and octet_length(spec::text) <= 2097152,
      false
    )
  )
);

create index site_versions_organisation_id_idx
  on public.site_versions (organisation_id);
create index site_versions_author_id_idx on public.site_versions (author_id);

-- Immutability. Fires for every role, including the table owner and
-- `service_role`, which bypass RLS. (There is also no UPDATE or DELETE
-- privilege or policy for anyone; the trigger is the guard that does not
-- depend on grants.) TRUNCATE is covered too, including TRUNCATE ... CASCADE
-- from `sites`.
create function public.site_versions_reject_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'site_versions is immutable: % is not allowed', tg_op
    using errcode = 'restrict_violation';
end;
$$;

revoke execute on function public.site_versions_reject_change()
  from public, anon, authenticated;

create trigger site_versions_immutable_row
  before update or delete on public.site_versions
  for each row execute function public.site_versions_reject_change();

create trigger site_versions_immutable_truncate
  before truncate on public.site_versions
  for each statement execute function public.site_versions_reject_change();

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.organisations enable row level security;
alter table public.projects enable row level security;
alter table public.sites enable row level security;
alter table public.site_versions enable row level security;

-- No policies on purpose (P5.3 adds them). Remove every default privilege, then
-- grant the server-side role only what it needs. `site_versions` gets no
-- UPDATE, DELETE or TRUNCATE even for `service_role`.
revoke all on table
  public.organisations,
  public.projects,
  public.sites,
  public.site_versions
from anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.organisations,
  public.projects,
  public.sites
to service_role;

grant select, insert on table public.site_versions to service_role;
