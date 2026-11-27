-- P4.4: media library storage.
--
-- One bucket, `media`, public for reads (a published site's images must load
-- for anonymous visitors; the object names are unguessable and a bucket that
-- is public bypasses RLS for reads only). Writes, updates and deletes and the
-- listing API go through the policies below, which scope every object to its
-- organisation by the path prefix `org/<organisation_id>/`.
--
-- Roles: admin and team may add, change and remove files; a client may only
-- list/read (clients can never delete content). Whether a team member may
-- edit a given site or section is P5.5's job, not storage's.
--
-- `memberships` is the minimum these policies need. P5.2 owns the data model
-- (assignments, grants, invites) and extends this table; it must keep the
-- columns and the role names. Both foreign keys restrict deletes (deactivate
-- people, archive organisations; P5.4a defines erasure).

create table public.memberships (
  organisation_id uuid not null
    references public.organisations (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete restrict,
  role text not null,
  created_at timestamptz not null default now(),
  primary key (organisation_id, user_id),
  constraint memberships_role_valid check (role in ('admin', 'team', 'client'))
);

create index memberships_user_id_idx on public.memberships (user_id);

alter table public.memberships enable row level security;

-- No policy and no grant for anon/authenticated (P5.3 adds what a person may
-- see). The helper below is security definer, so it can still read the table.
revoke all on table public.memberships from anon, authenticated, service_role;
grant select, insert, update, delete on table public.memberships to service_role;

-- True when the signed-in user holds one of `roles` in the organisation.
create function public.has_org_role(org uuid, roles text[])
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
      and m.role = any (roles)
  );
$$;

revoke execute on function public.has_org_role(uuid, text[]) from public, anon;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;

-- The organisation an object name belongs to, or null when the name is not
-- `org/<lowercase uuid>/<safe segments>`. Segments use letters, digits, dot,
-- underscore and hyphen only, and `.` / `..` are refused, so a name cannot
-- climb out of its prefix or name another organisation.
create function public.media_object_org(name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when name ~ '^org/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$'
      and name !~ '(^|/)\.\.?(/|$)'
      and char_length(name) <= 500
    then substring(name from 5 for 36)::uuid
  end;
$$;

grant execute on function public.media_object_org(text) to anon, authenticated;

-- The bucket. 50 MiB is the Supabase Free cap (it cannot be raised there).
-- SVG is not allowed (it can carry script).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media', 'media', true, 52428800,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif',
    'video/mp4', 'video/webm', 'text/vtt'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy media_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media'
    and public.has_org_role(
      public.media_object_org(name), array['admin', 'team', 'client']
    )
  );

create policy media_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
  );

create policy media_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
  )
  with check (
    bucket_id = 'media'
    and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
  );

create policy media_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
  );
