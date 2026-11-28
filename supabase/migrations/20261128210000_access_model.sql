-- P5.2: who may work on which project, and what else they may do there.
--
-- Three tables, all data only: nothing reads them for access yet. The policies
-- that check them are P5.3, the server check of section grants on save is P5.5,
-- the screens that fill them are P5.6.
--
--   memberships         (exists since P4.4) a person's role in an organisation.
--                       A role is held per organisation, never globally.
--   project_assignments a team member or client works on this project. Admins
--                       need none: an admin has every project of the
--                       organisation, so a row for an admin means nothing and
--                       the policies must look at the role first.
--   capability_grants   what a team member may do on an assigned project beyond
--                       editing content: design tokens, add or reorder
--                       sections, delete, publish, restore. One row per
--                       capability. No row, no right. Clients must never hold
--                       `delete`: the repository (`src/crm/access.ts`) refuses
--                       it today and P5.4 makes the database refuse it.
--   section_grants      a team member limited to specific sections of one site.
--                       The rule P5.5 enforces: NO rows for a person on a site
--                       means every section of the site; ANY rows means only the
--                       listed sections. `section_id` is the spec's own section
--                       id, which lives inside the JSON, so it cannot be a
--                       foreign key: a grant for a section that has since been
--                       deleted is harmless (it matches nothing).
--
-- Tenancy: every row names its organisation, and composite foreign keys make
-- the database refuse an assignment of a person who is not a member of that
-- organisation, a project of another organisation, a grant for a person who is
-- not assigned to the project, and a site that belongs to another project.
--
-- Deleting: these are access rows, not history, so taking access away is a
-- real DELETE by `service_role`. Every foreign key still restricts (the rule of
-- `core-tables.test.ts`: no cascade anywhere), so an assignment is removed after
-- its grants, which `removeFromProject` does in that order. Memberships and
-- projects are never deleted (RESTRICT) either, so a person
-- cannot lose their history by losing access; `site_versions` is untouched.
--
-- Access: like every table since P1.5, deliberately NOT granted yet. RLS is on,
-- there are no policies, `anon` and `authenticated` have no privileges, and
-- only `service_role` can reach them (P5.3 grants and polices them).

-- Target of the composite foreign keys below: the membership of a person in an
-- organisation (already unique as the primary key, so this only names it).
-- Nothing to add: the primary key (organisation_id, user_id) is the target.

create table public.project_assignments (
  organisation_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  -- Who gave the access. Kept for the history of who did what; set by the
  -- server. Users are never deleted (RESTRICT).
  assigned_by uuid references auth.users (id) on delete restrict,
  primary key (project_id, user_id),
  constraint project_assignments_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  constraint project_assignments_member_fkey
    foreign key (organisation_id, user_id)
    references public.memberships (organisation_id, user_id) on delete restrict
);

-- "Which projects is this person on" (the first thing every policy asks).
create index project_assignments_user_id_idx
  on public.project_assignments (user_id, organisation_id);
create index project_assignments_org_idx
  on public.project_assignments (organisation_id);

create table public.capability_grants (
  organisation_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  capability text not null,
  created_at timestamptz not null default now(),
  granted_by uuid references auth.users (id) on delete restrict,
  primary key (project_id, user_id, capability),
  constraint capability_grants_capability_valid check (
    capability in ('design_tokens', 'add_reorder', 'delete', 'publish', 'restore')
  ),
  -- Same organisation by construction: the assignment carries it.
  constraint capability_grants_assignment_fkey
    foreign key (project_id, user_id)
    references public.project_assignments (project_id, user_id)
    on delete restrict,
  constraint capability_grants_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict
);

create index capability_grants_org_idx
  on public.capability_grants (organisation_id);

create table public.section_grants (
  organisation_id uuid not null,
  project_id uuid not null,
  site_id uuid not null,
  user_id uuid not null,
  section_id text not null,
  created_at timestamptz not null default now(),
  granted_by uuid references auth.users (id) on delete restrict,
  primary key (site_id, user_id, section_id),
  -- The spec's idSchema: letters, digits, hyphen and underscore, 1 to 64.
  constraint section_grants_section_id_valid
    check (section_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint section_grants_assignment_fkey
    foreign key (project_id, user_id)
    references public.project_assignments (project_id, user_id)
    on delete restrict,
  -- The site must belong to this project (and so to this organisation).
  constraint section_grants_site_fkey
    foreign key (site_id, project_id)
    references public.sites (id, project_id) on delete restrict,
  constraint section_grants_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict
);

create index section_grants_user_idx
  on public.section_grants (user_id, project_id);
create index section_grants_org_idx on public.section_grants (organisation_id);

alter table public.project_assignments enable row level security;
alter table public.capability_grants enable row level security;
alter table public.section_grants enable row level security;

revoke all on table public.project_assignments, public.capability_grants,
  public.section_grants from anon, authenticated, service_role;
grant select, insert, update, delete on table public.project_assignments,
  public.capability_grants, public.section_grants to service_role;
