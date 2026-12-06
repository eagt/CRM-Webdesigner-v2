-- P9.8: who may export, and the audit log of exports. One append-only table,
-- like `review_events` (P6.4): every step is a row, nothing is edited or
-- deleted. Additive: one new table, nothing existing changes.
--
-- The brief: "Export site and content: admin yes, team no, client yes on plan
-- exit (self-serve or requested via admin)". There is no plan or billing model
-- yet, so "plan exit" is an administrator's decision, recorded here:
--
--   access_opened   an admin lets the client of this project export by
--                   themselves (self-serve). Project-wide.
--   access_closed   an admin takes that away again. Project-wide.
--   requested       the client asks the admin for an export. Project-wide.
--   declined        an admin turns a request down (a note says why).
--   fulfilled       an admin marks a request done (sent the package).
--   exported        a package was built and handed over: the audit row. Names
--                   the site, its version, the size and whether it was large.
--
-- Rules, held by a trigger so they bind every writer (a person's session, the
-- server key, the table owner), not only the screens:
--   * Only an administrator opens or closes access, declines or fulfils.
--   * Only a client asks. A request needs access to be closed (a client with
--     self-serve access has no reason to ask) and no request open.
--   * "declined" and "fulfilled" need an open request.
--   * "exported" by an administrator: always. By a client: only while access
--     is open. By a team member: never.
--   * "exported" names a site of the project and one of its versions.
--   * Steps of one project are serialised (the project row is locked).
-- Reading: an administrator reads everything of their organisation's
-- projects. An assigned client reads their project's steps and, of the audit
-- rows, only their own exports. A team member reads nothing. Another
-- organisation reads nothing.

create table public.export_events (
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  organisation_id uuid not null,
  project_id uuid not null,
  site_id uuid,
  version integer,
  kind text not null,
  actor_id uuid not null references auth.users (id) on delete restrict,
  note text,
  -- Audit details of an "exported" row.
  total_bytes bigint,
  file_count integer,
  large boolean,
  created_at timestamptz not null default now(),

  constraint export_events_kind_valid check (
    kind in (
      'access_opened', 'access_closed', 'requested', 'declined',
      'fulfilled', 'exported'
    )
  ),
  constraint export_events_note_valid
    check (note is null or length(btrim(note)) between 1 and 2000),
  constraint export_events_declined_need_note
    check (kind <> 'declined' or note is not null),
  constraint export_events_export_shape check (
    (kind = 'exported'
      and site_id is not null and version is not null
      and total_bytes is not null and total_bytes >= 0
      and file_count is not null and file_count >= 0
      and large is not null)
    or
    (kind <> 'exported'
      and site_id is null and version is null
      and total_bytes is null and file_count is null and large is null)
  ),
  constraint export_events_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  constraint export_events_site_same_project_fkey
    foreign key (site_id, project_id)
    references public.sites (id, project_id) on delete restrict,
  constraint export_events_version_fkey
    foreign key (site_id, version)
    references public.site_versions (site_id, version) on delete restrict,
  constraint export_events_actor_member_fkey
    foreign key (organisation_id, actor_id)
    references public.memberships (organisation_id, user_id)
    on delete restrict
);

create index export_events_project_idx
  on public.export_events (project_id, seq);
create index export_events_site_idx
  on public.export_events (site_id, seq) where site_id is not null;
create index export_events_org_idx on public.export_events (organisation_id);

create function public.export_events_check_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text;
  access_kind text;
  request_kind text;
begin
  -- Serialise the steps of one project.
  perform 1 from public.projects p where p.id = new.project_id for update;

  select m.role into actor_role
  from public.memberships m
  where m.organisation_id = new.organisation_id and m.user_id = new.actor_id;

  select e.kind into access_kind
  from public.export_events e
  where e.project_id = new.project_id
    and e.kind in ('access_opened', 'access_closed')
  order by e.seq desc limit 1;

  select e.kind into request_kind
  from public.export_events e
  where e.project_id = new.project_id
    and e.kind in ('requested', 'declined', 'fulfilled')
  order by e.seq desc limit 1;

  if new.kind in ('access_opened', 'access_closed', 'declined', 'fulfilled') then
    if actor_role is distinct from 'admin' then
      raise exception 'export:role only an administrator does this'
        using errcode = '23514';
    end if;
  end if;

  if new.kind = 'access_opened' then
    if access_kind = 'access_opened' then
      raise exception 'export:state access is already open'
        using errcode = '23514';
    end if;
  elsif new.kind = 'access_closed' then
    if access_kind is distinct from 'access_opened' then
      raise exception 'export:state access is not open'
        using errcode = '23514';
    end if;
  elsif new.kind = 'requested' then
    if actor_role is distinct from 'client' then
      raise exception 'export:role only the client asks for an export'
        using errcode = '23514';
    end if;
    if access_kind = 'access_opened' then
      raise exception 'export:state the client may export without asking'
        using errcode = '23514';
    end if;
    if request_kind = 'requested' then
      raise exception 'export:state a request is already open'
        using errcode = '23514';
    end if;
  elsif new.kind in ('declined', 'fulfilled') then
    if request_kind is distinct from 'requested' then
      raise exception 'export:state there is no open request'
        using errcode = '23514';
    end if;
  elsif new.kind = 'exported' then
    if actor_role = 'admin' then
      null;
    elsif actor_role = 'client' and access_kind = 'access_opened' then
      null;
    else
      raise exception 'export:role this person may not export'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger export_events_check_insert
  before insert on public.export_events
  for each row execute function public.export_events_check_insert();

create function public.export_events_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'export_events is append-only: % is not allowed', tg_op
    using errcode = '42501';
end;
$$;

create trigger export_events_immutable_row
  before update or delete on public.export_events
  for each row execute function public.export_events_immutable();
create trigger export_events_immutable_truncate
  before truncate on public.export_events
  for each statement execute function public.export_events_immutable();

alter table public.export_events enable row level security;

revoke all on table public.export_events from anon, authenticated, service_role;
grant select, insert on table public.export_events
  to authenticated, service_role;

revoke execute on function public.export_events_check_insert()
  from public, anon, authenticated;

-- An administrator of the organisation reads every step. An assigned client
-- reads the project's steps, and of the audit rows only their own. A team
-- member (and anyone outside the organisation) reads nothing.
create policy export_events_select on public.export_events
  for select to authenticated
  using (
    public.can_view_project(organisation_id, project_id)
    and (
      public.member_role(organisation_id, (select auth.uid())) = 'admin'
      or (
        public.member_role(organisation_id, (select auth.uid())) = 'client'
        and (kind <> 'exported' or actor_id = (select auth.uid()))
      )
    )
  );

create policy export_events_insert on public.export_events
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and public.can_view_project(organisation_id, project_id)
  );
