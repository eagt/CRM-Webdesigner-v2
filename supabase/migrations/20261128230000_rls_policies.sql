-- P5.3: row-level security for a signed-in person (`authenticated`), following
-- the brief's permissions table. Until now every table was reachable only by
-- `service_role` (server code). This migration lets a person's own session read
-- what they may see, and write only what is safe to write without a server.
--
-- How a policy decides, always in this order: is the person a member of the
-- row's organisation (`memberships`), then their role, then, for team members
-- and clients, are they assigned to the row's project (`project_assignments`).
-- The checks are small `security definer` functions with an empty search path,
-- so a policy does not depend on the person being allowed to read the tables
-- the check reads, and a policy on `memberships` cannot loop on itself.
--
--   admin   every project of their organisation
--   team    the projects they are assigned to
--   client  the projects they are assigned to (their own), read only
--
-- READ (select), per table:
--   organisations, organisation_settings   member; settings: admin only
--   memberships                            a person's own row; an admin sees all
--                                          of the organisation
--   projects, sites, site_versions         can view the project (above)
--   ai_usage                               admin only (the team's cost view)
--   project_assignments, capability_grants,
--   section_grants                         the person's own rows; an admin sees
--                                          all of the organisation
--
-- WRITE, only where nothing in the content can be taken away or changed behind
-- the application's back:
--   projects (insert, rename)              admin
--   project_assignments, capability_grants,
--   section_grants (insert, delete)        admin ("manage users and access"); a
--                                          client can never be given `delete`
--
-- Deliberately NOT written by a person's own session yet:
--   * `sites` and `site_versions` (a save). What a version may change depends
--     on the person's capabilities and section grants, which is checked by a
--     comparison of the new spec with the old one: P5.4 (clients never delete)
--     and P5.5 (section grants) add that guard in the database, and the
--     insert policy with it. Until then a version is written only by the
--     server actions, which enforce the `baseVersion` check, with `service_role`.
--   * `memberships`: roles change through the server (invitations, P5.1;
--     administration, P5.6).
--   * `organisation_settings`, `ai_usage`: written by the server (the limits
--     by P5.6, the usage by the two functions of P3.7).
--   * `ai_provider_settings`: no policy and no grant to `authenticated`, ever
--     (P3.7b): a browser must not read the ciphertext or change the address.
--   * Comments and review notes: the tables do not exist yet; they come with
--     their policies.
-- Nobody gets DELETE on content, and `anon` gets nothing at all.
--
-- The application still reads and writes with `service_role` after identifying
-- the person (P5.1); these policies are the second wall (principle: access is
-- enforced by RLS, not only in the UI) and are proven by
-- `tests/integration/rls-policies.test.ts` with real sign-ins.

-- ---------------------------------------------------------------------------
-- Helpers. `(select auth.uid())` so the planner evaluates it once per query.
-- ---------------------------------------------------------------------------

-- The signed-in person belongs to the organisation.
create function public.is_org_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
  );
$$;

-- The signed-in person may see the project: an admin of its organisation, or a
-- team member or client assigned to it. The project must belong to `org`.
create function public.can_view_project(org uuid, project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.projects p
      on p.organisation_id = m.organisation_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and p.id = project
      and (
        m.role = 'admin'
        or exists (
          select 1
          from public.project_assignments a
          where a.project_id = p.id
            and a.organisation_id = m.organisation_id
            and a.user_id = m.user_id
        )
      )
  );
$$;

-- The signed-in person may see the site (through its project).
create function public.can_view_site(site uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sites s
    where s.id = site
      and public.can_view_project(s.organisation_id, s.project_id)
  );
$$;

-- A person's role in an organisation, or null. For the rule that a client can
-- never be given the right to delete.
create function public.member_role(org uuid, person uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.memberships m
  where m.organisation_id = org
    and m.user_id = person;
$$;

revoke execute on function
  public.is_org_member(uuid),
  public.can_view_project(uuid, uuid),
  public.can_view_site(uuid),
  public.member_role(uuid, uuid)
  from public, anon;
grant execute on function
  public.is_org_member(uuid),
  public.can_view_project(uuid, uuid),
  public.can_view_site(uuid),
  public.member_role(uuid, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges. Explicit, because the hosted project has automatic grants off.
-- ---------------------------------------------------------------------------

grant select on table
  public.organisations,
  public.organisation_settings,
  public.memberships,
  public.projects,
  public.sites,
  public.site_versions,
  public.ai_usage,
  public.project_assignments,
  public.capability_grants,
  public.section_grants
  to authenticated;

grant insert on table public.projects to authenticated;
-- Only the name of a project can be changed by a person's session.
grant update (name) on table public.projects to authenticated;

grant insert, delete on table
  public.project_assignments,
  public.capability_grants,
  public.section_grants
  to authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

create policy organisations_select on public.organisations
  for select to authenticated
  using (public.is_org_member(id));

create policy organisation_settings_select on public.organisation_settings
  for select to authenticated
  using (public.has_org_role(organisation_id, array['admin']));

create policy memberships_select on public.memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_org_role(organisation_id, array['admin'])
  );

-- The admin test comes first and reads only `memberships`: a project that is
-- being inserted is not yet visible to `can_view_project` (it reads
-- `projects`), and an insert that returns its row would be refused.
create policy projects_select on public.projects
  for select to authenticated
  using (
    public.has_org_role(organisation_id, array['admin'])
    or public.can_view_project(organisation_id, id)
  );

create policy projects_insert on public.projects
  for insert to authenticated
  with check (public.has_org_role(organisation_id, array['admin']));

create policy projects_update on public.projects
  for update to authenticated
  using (public.has_org_role(organisation_id, array['admin']))
  with check (public.has_org_role(organisation_id, array['admin']));

create policy sites_select on public.sites
  for select to authenticated
  using (public.can_view_project(organisation_id, project_id));

create policy site_versions_select on public.site_versions
  for select to authenticated
  using (public.can_view_site(site_id));

create policy ai_usage_select on public.ai_usage
  for select to authenticated
  using (public.has_org_role(organisation_id, array['admin']));

create policy project_assignments_select on public.project_assignments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_org_role(organisation_id, array['admin'])
  );

create policy project_assignments_insert on public.project_assignments
  for insert to authenticated
  with check (public.has_org_role(organisation_id, array['admin']));

create policy project_assignments_delete on public.project_assignments
  for delete to authenticated
  using (public.has_org_role(organisation_id, array['admin']));

create policy capability_grants_select on public.capability_grants
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_org_role(organisation_id, array['admin'])
  );

create policy capability_grants_insert on public.capability_grants
  for insert to authenticated
  with check (
    public.has_org_role(organisation_id, array['admin'])
    -- A client can never be given the right to delete (P5.4 adds the guard
    -- that also covers the server's own writes).
    and not (
      capability = 'delete'
      and public.member_role(organisation_id, user_id) = 'client'
    )
  );

create policy capability_grants_delete on public.capability_grants
  for delete to authenticated
  using (public.has_org_role(organisation_id, array['admin']));

create policy section_grants_select on public.section_grants
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_org_role(organisation_id, array['admin'])
  );

create policy section_grants_insert on public.section_grants
  for insert to authenticated
  with check (public.has_org_role(organisation_id, array['admin']));

create policy section_grants_delete on public.section_grants
  for delete to authenticated
  using (public.has_org_role(organisation_id, array['admin']));
