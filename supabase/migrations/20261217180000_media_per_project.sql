-- X.3c (audit F-01): the `media` bucket is scoped per project.
--
-- Until now a file's name said only its organisation, so every member of an
-- organisation, clients included, could list every client's files, and every
-- team member could overwrite or remove them. New files are named
--
--   org/<organisation_id>/project/<project_id>/<unique>/<file>
--
-- and the policies decide by the project in the name:
--
--   read (list, download through the API)  `can_view_project`, or an
--                                          administrator of the organisation
--   add                                    an administrator, or a team member
--                                          assigned to the project; the project
--                                          is of the organisation and not archived
--   overwrite, move, remove                the same; an administrator also for
--                                          a file of an archived or erased project
--
-- Files stored before this migration are NOT moved: saved versions are
-- immutable and hold their public addresses. Which project may read one is
-- recorded once, from the versions that name it, in
-- `private.media_legacy_files`. Only an administrator changes or removes one,
-- and nobody adds a new file at an old name.
--
-- The bucket stays public for reads by address (published sites need that).
-- The `.woff2` rule of 20261216110000 stays: only the server writes fonts.
--
-- Running app: the previous code uploads through signed addresses and the
-- server's key, which these policies do not apply to, so it keeps working
-- until the new code is deployed. The one exception is copying pictures
-- during a site import (the person's own client), which skips the pictures
-- until then. After deploying, run `select private.claim_legacy_media();`
-- once more for files the previous code stored in between.

-- The project an object name belongs to, or null for an old name or one that
-- is not valid at all.
create function public.media_object_project(name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when public.media_object_org(name) is not null
      and name ~ '^org/[0-9a-f-]{36}/project/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.'
    then substring(name from 50 for 36)::uuid
  end;
$$;

grant execute on function public.media_object_project(text) to anon, authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create table private.media_legacy_files (
  name text not null,
  organisation_id uuid not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  primary key (name, project_id)
);

create index media_legacy_files_project_idx on private.media_legacy_files (project_id);

alter table private.media_legacy_files enable row level security;
revoke all on table private.media_legacy_files
  from public, anon, authenticated, service_role;

-- Records, for every old file that no project has claimed yet, the projects
-- whose saved versions name it. A file that already has a project is never
-- touched again: otherwise naming another project's file in a new version
-- would give access to it. Returns how many rows were added.
create function private.claim_legacy_media()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  added integer;
begin
  with named as (
    select distinct s.organisation_id, s.project_id, m.parts[1] as name
    from public.site_versions v
    join public.sites s on s.id = v.site_id
    cross join lateral regexp_matches(
      v.spec::text,
      '/storage/v1/object/public/media/(org/[0-9a-f-]{36}(?:/[A-Za-z0-9._-]+)+)',
      'g'
    ) as m(parts)
  )
  insert into private.media_legacy_files (name, organisation_id, project_id)
  select n.name, n.organisation_id, n.project_id
  from named n
  join storage.objects o on o.bucket_id = 'media' and o.name = n.name
  where public.media_object_org(n.name) = n.organisation_id
    and public.media_object_project(n.name) is null
    and not exists (
      select 1 from private.media_legacy_files f where f.name = n.name
    );
  get diagnostics added = row_count;
  return added;
end;
$$;

revoke execute on function private.claim_legacy_media()
  from public, anon, authenticated, service_role;

select private.claim_legacy_media();

-- The signed-in person may read the object with this name.
create function public.can_read_media(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(public.media_object_org(name), array['admin'])
    or case
      when public.media_object_project(name) is not null then
        public.can_view_project(
          public.media_object_org(name), public.media_object_project(name)
        )
      else exists (
        select 1
        from private.media_legacy_files f
        where f.name = can_read_media.name
          and f.organisation_id = public.media_object_org(can_read_media.name)
          and public.can_view_project(f.organisation_id, f.project_id)
      )
    end;
$$;

-- The signed-in person may put a file at this name (a new file, or the new
-- content or new name of one).
create function public.can_write_media(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    join public.memberships m on m.organisation_id = p.organisation_id
    where p.id = public.media_object_project(can_write_media.name)
      and p.organisation_id = public.media_object_org(can_write_media.name)
      and p.archived_at is null
      and m.user_id = (select auth.uid())
      and (
        m.role = 'admin'
        or (
          m.role = 'team'
          and exists (
            select 1
            from public.project_assignments a
            where a.project_id = p.id
              and a.organisation_id = p.organisation_id
              and a.user_id = m.user_id
          )
        )
      )
  );
$$;

revoke execute on function
  public.can_read_media(text), public.can_write_media(text)
  from public, anon;
grant execute on function
  public.can_read_media(text), public.can_write_media(text)
  to authenticated;

alter policy media_select on storage.objects using (
  bucket_id = 'media' and public.can_read_media(name)
);

alter policy media_insert on storage.objects with check (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and public.can_write_media(name)
);

alter policy media_update on storage.objects using (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and (
    public.can_write_media(name)
    or public.has_org_role(public.media_object_org(name), array['admin'])
  )
) with check (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and public.can_write_media(name)
);

alter policy media_delete on storage.objects using (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and (
    public.can_write_media(name)
    or public.has_org_role(public.media_object_org(name), array['admin'])
  )
);
