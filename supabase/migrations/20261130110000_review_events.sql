-- P6.4: review states. The team asks for a review of a version of a site, and
-- the client (or anyone else on the project) approves it or asks for changes.
-- Every step is a row, recorded per VERSION; the state of a version is its
-- latest row. Additive: one new table.
--
--   requested          the team asks for a review of this version
--   approved           the version is approved (final for that version)
--   changes_requested  the version needs changes (a note says which)
--
-- Rules, held by a trigger so they bind every writer (a person's session, the
-- server key, the table owner), not only the screens:
--   * Only the latest version of a site can be reviewed. A new version
--     replaces what was under review, so an old request cannot be approved
--     later by mistake.
--   * Only an administrator or a team member asks for a review (not a client).
--   * "requested" needs no open request and no approval on that version
--     (nothing, or changes_requested, came last).
--   * "approved" and "changes_requested" need an open request on that version.
--   * "changes_requested" needs a note.
--   * Steps of one site are serialised (the site row is locked), so two people
--     answering one request at the same moment cannot both succeed.
-- Who may write or read: everyone who may see the project, as themselves
-- (`can_view_project`); the brief gives all three roles "approve or request
-- changes". The rows are append-only: nothing is edited or deleted.

create table public.review_events (
  -- The order of the steps; created_at can tie inside one transaction.
  seq bigint generated always as identity primary key,
  id uuid not null default gen_random_uuid() unique,
  organisation_id uuid not null,
  project_id uuid not null,
  site_id uuid not null,
  version integer not null,
  kind text not null,
  actor_id uuid not null references auth.users (id) on delete restrict,
  note text,
  created_at timestamptz not null default now(),

  constraint review_events_kind_valid
    check (kind in ('requested', 'approved', 'changes_requested')),
  constraint review_events_note_valid
    check (note is null or length(btrim(note)) between 1 and 2000),
  constraint review_events_changes_need_note
    check (kind <> 'changes_requested' or note is not null),
  constraint review_events_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  constraint review_events_site_same_project_fkey
    foreign key (site_id, project_id)
    references public.sites (id, project_id) on delete restrict,
  constraint review_events_version_fkey
    foreign key (site_id, version)
    references public.site_versions (site_id, version) on delete restrict,
  constraint review_events_actor_member_fkey
    foreign key (organisation_id, actor_id)
    references public.memberships (organisation_id, user_id)
    on delete restrict
);

create index review_events_site_idx
  on public.review_events (site_id, version, seq);
create index review_events_project_idx
  on public.review_events (project_id, seq);
create index review_events_org_idx on public.review_events (organisation_id);

-- The state rules. `security definer` so it reads the history whoever writes.
create function public.review_events_check_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  latest integer;
  last_kind text;
  actor_role text;
begin
  -- Serialise the steps of one site.
  perform 1 from public.sites s where s.id = new.site_id for update;

  select max(v.version) into latest
  from public.site_versions v where v.site_id = new.site_id;
  if new.version is distinct from latest then
    raise exception 'review:stale only the latest version can be reviewed'
      using errcode = '23514';
  end if;

  select e.kind into last_kind
  from public.review_events e
  where e.site_id = new.site_id and e.version = new.version
  order by e.seq desc limit 1;

  if new.kind = 'requested' then
    select m.role into actor_role
    from public.memberships m
    where m.organisation_id = new.organisation_id and m.user_id = new.actor_id;
    if actor_role is distinct from 'admin' and actor_role is distinct from 'team' then
      raise exception 'review:role only the team asks for a review'
        using errcode = '23514';
    end if;
    if last_kind in ('requested', 'approved') then
      raise exception 'review:state this version already has a review'
        using errcode = '23514';
    end if;
  else
    if last_kind is distinct from 'requested' then
      raise exception 'review:state there is no open request on this version'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger review_events_check_insert
  before insert on public.review_events
  for each row execute function public.review_events_check_insert();

create function public.review_events_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'review_events is append-only: % is not allowed', tg_op
    using errcode = '42501';
end;
$$;

create trigger review_events_immutable_row
  before update or delete on public.review_events
  for each row execute function public.review_events_immutable();
create trigger review_events_immutable_truncate
  before truncate on public.review_events
  for each statement execute function public.review_events_immutable();

alter table public.review_events enable row level security;

revoke all on table public.review_events from anon, authenticated, service_role;
grant select, insert on table public.review_events
  to authenticated, service_role;

revoke execute on function public.review_events_check_insert() from public, anon, authenticated;

create policy review_events_select on public.review_events
  for select to authenticated
  using (public.can_view_project(organisation_id, project_id));

create policy review_events_insert on public.review_events
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and public.can_view_project(organisation_id, project_id)
  );
