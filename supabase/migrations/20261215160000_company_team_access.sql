-- A company's rename, delete and restore run on the server, for an
-- administrator or a team member assigned to it (never through the browser).
-- This migration only hardens what a delete races against.
-- Browser sessions can create only the fields a live company needs.
revoke insert on table public.projects from authenticated;
grant insert (organisation_id, name) on table public.projects to authenticated;

-- Serialize an archive with a version insert, including a site's first version.
create or replace function public.site_versions_reject_when_archived()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  site_archived timestamptz;
  project_archived timestamptz;
begin
  select s.archived_at, p.archived_at into site_archived, project_archived
  from public.sites s join public.projects p on p.id = s.project_id
  where s.id = new.site_id
  for share of s, p;
  if site_archived is not null or project_archived is not null then
    raise exception 'this site is archived: un-archive it before saving a new version'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$$;

-- Company names are at most 120 characters, as the server action already
-- enforces. NOT VALID keeps any older, longer name readable; every new insert
-- and every rename is checked.
alter table public.projects
  add constraint projects_name_max_length check (char_length(name) <= 120) not valid;
