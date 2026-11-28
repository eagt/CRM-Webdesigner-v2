-- P5.4a: archive instead of delete, and the erasure process.
--
-- 1. ARCHIVE. Nothing with history is ever deleted by the application: every
--    foreign key restricts and `site_versions` is immutable. To take a project
--    or a site out of sight, set `archived_at` (null = live). An archived row:
--      * is hidden from the lists (`src/crm/archive.ts`; a site in an archived
--        project is hidden with it) and from the default project for new sites,
--      * keeps all its history and stays READABLE by id, and by RLS for the
--        people who could read it before, so a client can still export,
--      * cannot get a new version (the trigger below): archived is read only.
--    Un-archiving is setting the column back to null. Only `service_role`
--    writes it (the repository, after an admin check): no policy and no column
--    privilege for a person's own session.
--
-- 2. ERASURE. A genuine "delete everything for this client" or "erase this
--    person" request must be possible although history is immutable and
--    `author_id` is not null. Two reviewed functions, callable ONLY by the
--    database owner (run from the dashboard SQL editor or `psql` by whoever
--    handles the request; not by `service_role`, `authenticated` or `anon`, so
--    no application bug or leaked key can erase). Each is one transaction:
--    the guards that make history immutable are switched off inside it and are
--    on again at commit (`ALTER TABLE ... DISABLE TRIGGER` is transactional),
--    and any failure rolls everything back.
--
--      erase_person(person)   moves everything the person authored to a fixed
--                             "erased person" placeholder (an Auth user that
--                             cannot sign in): versions, the id stored in each
--                             version's `meta.updatedBy`, AI usage, the
--                             provider-settings editor, who assigned or granted
--                             what. Then removes their grants, assignments and
--                             memberships and deletes their Auth account.
--                             Versions, sites and projects stay. Refuses the
--                             sole administrator of an organisation.
--      erase_project(project) deletes a project and everything under it: AI
--                             usage, versions, sites, grants, assignments.
--
--    What neither can do, by design (the runbook is in docs/tasks.md, P5.4a):
--    media FILES live in Storage under `org/<organisation id>/`, shared by the
--    organisation's projects, so they are not removed here (delete them with
--    the Storage API); names, addresses or other personal data typed INTO a
--    site's content or a change summary are the content, not the author, so
--    erasing them is a decision for a person to make, version by version.

alter table public.projects add column archived_at timestamptz;
alter table public.sites add column archived_at timestamptz;

-- Live rows are the common case; the lists read them.
create index projects_live_idx on public.projects (organisation_id, created_at)
  where archived_at is null;
create index sites_live_idx on public.sites (organisation_id, project_id, created_at)
  where archived_at is null;

-- A project or site that is archived takes no new version. The error is
-- `object_not_in_prerequisite_state` (55000), which the repository reports as
-- `archived`.
create function public.site_versions_reject_when_archived()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.sites s
    join public.projects p on p.id = s.project_id
    where s.id = new.site_id
      and (s.archived_at is not null or p.archived_at is not null)
  ) then
    raise exception 'this site is archived: un-archive it before saving a new version'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$$;

revoke execute on function public.site_versions_reject_when_archived()
  from public, anon, authenticated;

-- A first version is part of making the site, so it comes before the site can
-- be archived: the guard applies to every insert all the same.
create trigger site_versions_reject_when_archived
  before insert on public.site_versions
  for each row execute function public.site_versions_reject_when_archived();

-- ---------------------------------------------------------------------------
-- Erasure
-- ---------------------------------------------------------------------------

-- The placeholder every erased person is replaced by. Fixed, so a run can be
-- repeated and a reader of the data can tell "erased" from "never known". It is
-- an Auth user with no email and no password, so nobody can sign in as it.
create function public.erased_person_id()
returns uuid
language sql
immutable
set search_path = ''
as $$ select '00000000-0000-4000-8000-0000000000e0'::uuid $$;

create function public.erase_person(person uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  placeholder uuid := public.erased_person_id();
  counts jsonb := '{}'::jsonb;
  n integer;
  sole record;
begin
  if person is null or person = placeholder then
    raise exception 'erase_person: not a person that can be erased';
  end if;
  if not exists (select 1 from auth.users where id = person) then
    raise exception 'erase_person: there is no such person';
  end if;

  -- The last administrator cannot be erased: the organisation would be left
  -- with nobody who can manage it. Decide who takes over first.
  select m.organisation_id into sole
  from public.memberships m
  where m.user_id = person
    and m.role = 'admin'
    and not exists (
      select 1 from public.memberships o
      where o.organisation_id = m.organisation_id
        and o.role = 'admin'
        and o.user_id <> person
    )
  limit 1;
  if found then
    raise exception 'erase_person: this person is the only administrator of organisation %; make someone else an administrator first', sole.organisation_id;
  end if;

  insert into auth.users (id, aud, role, raw_user_meta_data, created_at, updated_at)
  values (placeholder, 'authenticated', 'authenticated',
          '{"erased": true}'::jsonb, now(), now())
  on conflict (id) do nothing;

  alter table public.site_versions disable trigger site_versions_immutable_row;
  alter table public.ai_usage disable trigger ai_usage_guard_update;

  update public.site_versions
  set author_id = placeholder,
      spec = jsonb_set(spec, '{meta,updatedBy}', to_jsonb(placeholder::text))
  where author_id = person;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('versions', n);

  -- The id can also be in `meta.updatedBy` of a version someone else authored
  -- (a restore copies an older spec): replace it there too.
  update public.site_versions
  set spec = jsonb_set(spec, '{meta,updatedBy}', to_jsonb(placeholder::text))
  where spec #>> '{meta,updatedBy}' = person::text;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('stamps', n);

  update public.ai_usage set author_id = placeholder where author_id = person;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('ai_usage', n);

  alter table public.site_versions enable trigger site_versions_immutable_row;
  alter table public.ai_usage enable trigger ai_usage_guard_update;

  update public.ai_provider_settings set updated_by = placeholder
  where updated_by = person;
  update public.project_assignments set assigned_by = null
  where assigned_by = person;
  update public.capability_grants set granted_by = null where granted_by = person;
  update public.section_grants set granted_by = null where granted_by = person;

  -- Their own access, then the account. Grants hang on assignments, which hang
  -- on memberships: remove from the leaf up.
  delete from public.section_grants where user_id = person;
  delete from public.capability_grants where user_id = person;
  delete from public.project_assignments where user_id = person;
  delete from public.memberships where user_id = person;
  delete from auth.users where id = person;

  return counts;
end;
$$;

create function public.erase_project(target uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  counts jsonb := '{}'::jsonb;
  n integer;
begin
  if not exists (select 1 from public.projects where id = target) then
    raise exception 'erase_project: there is no such project';
  end if;

  alter table public.site_versions disable trigger site_versions_immutable_row;

  delete from public.ai_usage where project_id = target;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('ai_usage', n);

  delete from public.section_grants where project_id = target;
  delete from public.capability_grants where project_id = target;
  delete from public.project_assignments where project_id = target;

  delete from public.site_versions
  where site_id in (select id from public.sites where project_id = target);
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('versions', n);

  alter table public.site_versions enable trigger site_versions_immutable_row;

  delete from public.sites where project_id = target;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('sites', n);

  delete from public.projects where id = target;
  return counts;
end;
$$;

revoke execute on function
  public.erased_person_id(),
  public.erase_person(uuid),
  public.erase_project(uuid)
  from public, anon, authenticated, service_role;
