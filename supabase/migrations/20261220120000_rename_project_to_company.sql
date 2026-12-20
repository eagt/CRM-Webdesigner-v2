-- X.30: the domain concept "project" is renamed "company" (the screens already
-- say Company). Nothing is live and there is no customer data, so this is a clean
-- rename: no old names are kept, and the legacy media-file machinery of
-- X.3c (old storage names with no company) is removed with it.
--
-- Renaming a table or column updates the policies and constraints that use it,
-- but not the text of a function body and not a function's parameter names, so
-- those are re-created here.
--
-- Storage names become org/<organisation_id>/company/<company_id>/<unique>/<file>.
-- A file stored under an older name stays in the bucket; only an administrator
-- of its organisation can read or change it through the API, and its public
-- address still works.

-- 1. Legacy media machinery ---------------------------------------------------
drop function private.claim_legacy_media();
drop table private.media_legacy_files;

-- 2. Tables -------------------------------------------------------------------
alter table public.projects rename to companies;
alter table public.project_assignments rename to company_assignments;
alter table public.project_notes rename to company_notes;

-- 3. Columns ------------------------------------------------------------------
alter table public.ai_usage rename column project_id to company_id;
alter table public.capability_grants rename column project_id to company_id;
alter table public.email_outbox rename column project_id to company_id;
alter table public.export_events rename column project_id to company_id;
alter table public.company_assignments rename column project_id to company_id;
alter table public.company_notes rename column project_id to company_id;
alter table public.review_comments rename column project_id to company_id;
alter table public.review_events rename column project_id to company_id;
alter table public.section_grants rename column project_id to company_id;
alter table public.sites rename column project_id to company_id;

-- 4. Indexes ------------------------------------------------------------------
alter index public.ai_usage_project_idx rename to ai_usage_company_idx;
alter index public.export_events_project_idx rename to export_events_company_idx;
alter index public.project_assignments_org_idx rename to company_assignments_org_idx;
alter index public.project_assignments_user_id_idx rename to company_assignments_user_id_idx;
alter index public.project_notes_org_idx rename to company_notes_org_idx;
alter index public.project_notes_project_idx rename to company_notes_company_idx;
alter index public.projects_live_idx rename to companies_live_idx;
alter index public.projects_organisation_id_idx rename to companies_organisation_id_idx;
alter index public.review_comments_project_idx rename to review_comments_company_idx;
alter index public.review_events_project_idx rename to review_events_company_idx;
alter index public.sites_project_id_idx rename to sites_company_id_idx;

-- 5. Constraints (a key constraint carries its index with it) --------------
alter table public.ai_usage rename constraint ai_usage_project_same_organisation_fkey to ai_usage_company_same_organisation_fkey;
alter table public.ai_usage rename constraint ai_usage_site_same_project_fkey to ai_usage_site_same_company_fkey;
alter table public.export_events rename constraint export_events_project_same_organisation_fkey to export_events_company_same_organisation_fkey;
alter table public.export_events rename constraint export_events_site_same_project_fkey to export_events_site_same_company_fkey;
alter table public.company_assignments rename constraint project_assignments_assigned_by_fkey to company_assignments_assigned_by_fkey;
alter table public.company_assignments rename constraint project_assignments_member_fkey to company_assignments_member_fkey;
alter table public.company_assignments rename constraint project_assignments_pkey to company_assignments_pkey;
alter table public.company_assignments rename constraint project_assignments_project_same_organisation_fkey to company_assignments_company_same_organisation_fkey;
alter table public.company_notes rename constraint project_notes_author_id_fkey to company_notes_author_id_fkey;
alter table public.company_notes rename constraint project_notes_author_member_fkey to company_notes_author_member_fkey;
alter table public.company_notes rename constraint project_notes_body_valid to company_notes_body_valid;
alter table public.company_notes rename constraint project_notes_pkey to company_notes_pkey;
alter table public.company_notes rename constraint project_notes_project_same_organisation_fkey to company_notes_company_same_organisation_fkey;
alter table public.companies rename constraint projects_id_organisation_id_key to companies_id_organisation_id_key;
alter table public.companies rename constraint projects_name_max_length to companies_name_max_length;
alter table public.companies rename constraint projects_name_not_blank to companies_name_not_blank;
alter table public.companies rename constraint projects_organisation_id_fkey to companies_organisation_id_fkey;
alter table public.companies rename constraint projects_pkey to companies_pkey;
alter table public.review_comments rename constraint review_comments_project_same_organisation_fkey to review_comments_company_same_organisation_fkey;
alter table public.review_comments rename constraint review_comments_site_same_project_fkey to review_comments_site_same_company_fkey;
alter table public.review_events rename constraint review_events_project_same_organisation_fkey to review_events_company_same_organisation_fkey;
alter table public.review_events rename constraint review_events_site_same_project_fkey to review_events_site_same_company_fkey;
alter table public.sites rename constraint sites_project_same_organisation_fkey to sites_company_same_organisation_fkey;
alter table public.sites rename constraint sites_id_project_id_key to sites_id_company_id_key;

-- 6. Triggers -----------------------------------------------------------------
alter trigger project_notes_immutable_truncate on public.company_notes rename to company_notes_immutable_truncate;
alter trigger project_notes_immutable_row on public.company_notes rename to company_notes_immutable_row;

-- 7. Policies: new names; the expressions follow the renamed tables and columns,
--    and the ones that call can_view_project are pointed at can_view_company.
alter policy project_assignments_delete on public.company_assignments rename to company_assignments_delete;
alter policy project_assignments_insert on public.company_assignments rename to company_assignments_insert;
alter policy project_assignments_select on public.company_assignments rename to company_assignments_select;
alter policy project_notes_insert on public.company_notes rename to company_notes_insert;
alter policy project_notes_select on public.company_notes rename to company_notes_select;
alter policy projects_insert on public.companies rename to companies_insert;
alter policy projects_select on public.companies rename to companies_select;
alter policy projects_update on public.companies rename to companies_update;

-- 8. Functions ----------------------------------------------------------------
-- New name or new parameter names cannot be done with "create or replace" while
-- policies depend on the old function, so the company helpers are created first,
-- the policies are pointed at them, and the old ones are dropped at the end.

create function public.can_view_company(org uuid, company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.companies c
      on c.organisation_id = m.organisation_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and c.id = company
      and (
        m.role = 'admin'
        or exists (
          select 1
          from public.company_assignments a
          where a.company_id = c.id
            and a.organisation_id = m.organisation_id
            and a.user_id = m.user_id
        )
      )
  );
$$;

revoke execute on function public.can_view_company(uuid, uuid) from public, anon;
grant execute on function public.can_view_company(uuid, uuid)
  to authenticated, service_role;

-- Pointed at the new helper, with the same rules as before.
alter policy export_events_insert on public.export_events
  with check (
    actor_id = (select auth.uid())
    and public.can_view_company(organisation_id, company_id)
  );
alter policy export_events_select on public.export_events
  using (
    public.can_view_company(organisation_id, company_id)
    and (
      public.member_role(organisation_id, (select auth.uid())) = 'admin'
      or (
        public.member_role(organisation_id, (select auth.uid())) = 'client'
        and (kind <> 'exported' or actor_id = (select auth.uid()))
      )
    )
  );
alter policy company_notes_insert on public.company_notes
  with check (
    author_id = (select auth.uid())
    and public.can_view_company(organisation_id, company_id)
  );
alter policy company_notes_select on public.company_notes
  using (public.can_view_company(organisation_id, company_id));
alter policy companies_select on public.companies
  using (
    public.has_org_role(organisation_id, array['admin'])
    or public.can_view_company(organisation_id, id)
  );
alter policy review_comments_insert on public.review_comments
  with check (
    author_id = (select auth.uid())
    and public.can_view_company(organisation_id, company_id)
  );
alter policy review_comments_resolve on public.review_comments
  using (
    parent_id is null and public.can_view_company(organisation_id, company_id)
  )
  with check (
    parent_id is null
    and public.can_view_company(organisation_id, company_id)
    and (resolved_by is null or resolved_by = (select auth.uid()))
  );
alter policy review_comments_select on public.review_comments
  using (public.can_view_company(organisation_id, company_id));
alter policy review_events_insert on public.review_events
  with check (
    actor_id = (select auth.uid())
    and public.can_view_company(organisation_id, company_id)
  );
alter policy review_events_select on public.review_events
  using (public.can_view_company(organisation_id, company_id));
alter policy sites_select on public.sites
  using (public.can_view_company(organisation_id, company_id));

-- The media object name helper. The company is the folder after "company/".
create function public.media_object_company(name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when public.media_object_org(name) is not null
      and name ~ '^org/[0-9a-f-]{36}/company/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.'
    then substring(name from 50 for 36)::uuid
  end;
$$;

grant execute on function public.media_object_company(text)
  to anon, authenticated, service_role;

-- Same names, same parameters: the body is replaced (grants are kept).

create or replace function public.can_view_site(site uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.sites s
    where s.id = site
      and public.can_view_company(s.organisation_id, s.company_id)
  );
$function$;

create or replace function public.can_read_media(name text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select public.has_org_role(public.media_object_org(name), array['admin'])
    or (
      public.media_object_company(name) is not null
      and public.can_view_company(
        public.media_object_org(name), public.media_object_company(name)
      )
    );
$function$;

create or replace function public.can_write_media(name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.companies p
    join public.memberships m on m.organisation_id = p.organisation_id
    where p.id = public.media_object_company(can_write_media.name)
      and p.organisation_id = public.media_object_org(can_write_media.name)
      and p.archived_at is null
      and m.user_id = (select auth.uid())
      and (
        m.role = 'admin'
        or (
          m.role = 'team'
          and exists (
            select 1
            from public.company_assignments a
            where a.company_id = p.id
              and a.organisation_id = p.organisation_id
              and a.user_id = m.user_id
          )
        )
      )
  );
$function$;

create or replace function public.erase_person(person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  update public.company_assignments set assigned_by = null
  where assigned_by = person;
  update public.capability_grants set granted_by = null where granted_by = person;
  update public.section_grants set granted_by = null where granted_by = person;

  -- Their own access, then the account. Grants hang on assignments, which hang
  -- on memberships: remove from the leaf up.
  delete from public.section_grants where user_id = person;
  delete from public.capability_grants where user_id = person;
  delete from public.company_assignments where user_id = person;
  delete from public.memberships where user_id = person;
  delete from auth.users where id = person;

  return counts;
end;
$function$;

create or replace function public.ai_usage_guard_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.finished_at is not null then
    raise exception 'ai_usage: a finished row cannot change'
      using errcode = 'restrict_violation';
  end if;
  if new.finished_at is null then
    raise exception 'ai_usage: an update must finish the row'
      using errcode = 'restrict_violation';
  end if;
  if new.id is distinct from old.id
    or new.organisation_id is distinct from old.organisation_id
    or new.company_id is distinct from old.company_id
    or new.author_id is distinct from old.author_id
    or new.kind is distinct from old.kind
    or new.started_at is distinct from old.started_at
    or new.reserved_tokens is distinct from old.reserved_tokens
    or (old.site_id is not null and new.site_id is distinct from old.site_id)
  then
    raise exception 'ai_usage: only the result of a request can be recorded'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$function$;

create or replace function public.export_events_check_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_role text;
  access_kind text;
  request_kind text;
begin
  -- Serialise the steps of one company.
  perform 1 from public.companies p where p.id = new.company_id for update;

  select m.role into actor_role
  from public.memberships m
  where m.organisation_id = new.organisation_id and m.user_id = new.actor_id;

  select e.kind into access_kind
  from public.export_events e
  where e.company_id = new.company_id
    and e.kind in ('access_opened', 'access_closed')
  order by e.seq desc limit 1;

  select e.kind into request_kind
  from public.export_events e
  where e.company_id = new.company_id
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
$function$;

create or replace function public.site_versions_reject_when_archived()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  site_archived timestamptz;
  company_archived timestamptz;
begin
  select s.archived_at, p.archived_at into site_archived, company_archived
  from public.sites s join public.companies p on p.id = s.company_id
  where s.id = new.site_id
  for share of s, p;
  if site_archived is not null or company_archived is not null then
    raise exception 'this site is archived: un-archive it before saving a new version'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$function$;

create or replace function public.review_comments_resolve_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'review_comments cannot be deleted: % is not allowed', tg_op
      using errcode = '42501';
  end if;
  if (new.id, new.organisation_id, new.company_id, new.site_id, new.version,
      new.parent_id, new.section_id, new.page_slug, new.point_x, new.point_y,
      new.author_id, new.body, new.created_at, new.quote)
     is distinct from
     (old.id, old.organisation_id, old.company_id, old.site_id, old.version,
      old.parent_id, old.section_id, old.page_slug, old.point_x, old.point_y,
      old.author_id, old.body, old.created_at, old.quote) then
    raise exception 'a comment cannot be changed, only resolved or reopened'
      using errcode = '42501';
  end if;
  if old.parent_id is not null
     and (new.resolved_at is not null or new.resolved_by is not null) then
    raise exception 'only a root comment can be resolved'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

-- The trigger function of company_notes keeps its triggers when renamed.
alter function public.project_notes_immutable() rename to company_notes_immutable;
create or replace function public.company_notes_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'company_notes is append-only: % is not allowed', tg_op
    using errcode = '42501';
end;
$function$;

-- Erasing a company.
alter function public.erase_project(uuid) rename to erase_company;
create or replace function public.erase_company(target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  counts jsonb := '{}'::jsonb;
  n integer;
begin
  if not exists (select 1 from public.companies where id = target) then
    raise exception 'erase_company: there is no such company';
  end if;

  alter table public.site_versions disable trigger site_versions_immutable_row;

  delete from public.ai_usage where company_id = target;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('ai_usage', n);

  delete from public.section_grants where company_id = target;
  delete from public.capability_grants where company_id = target;
  delete from public.company_assignments where company_id = target;

  delete from public.site_versions
  where site_id in (select id from public.sites where company_id = target);
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('versions', n);

  alter table public.site_versions enable trigger site_versions_immutable_row;

  delete from public.sites where company_id = target;
  get diagnostics n = row_count;
  counts := counts || jsonb_build_object('sites', n);

  delete from public.companies where id = target;
  return counts;
end;
$function$;

-- A new parameter name (and a new result column name) needs drop and create.
drop function public.create_site(uuid, uuid, uuid, jsonb, uuid, text);
create function public.create_site(p_organisation_id uuid, p_company_id uuid, p_site_id uuid, p_spec jsonb, p_author_id uuid, p_change_summary text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_created_at timestamptz;
begin
  insert into public.sites (id, organisation_id, company_id)
  values (p_site_id, p_organisation_id, p_company_id);

  insert into public.site_versions
    (organisation_id, site_id, version, spec, author_id, change_summary)
  values
    (p_organisation_id, p_site_id, 1, p_spec, p_author_id, p_change_summary)
  returning created_at into v_created_at;

  return v_created_at;
end;
$function$;

revoke execute on function
  public.create_site(uuid, uuid, uuid, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function
  public.create_site(uuid, uuid, uuid, jsonb, uuid, text) to service_role;

drop function public.ai_usage_totals(uuid, timestamptz, timestamptz);
create function public.ai_usage_totals(p_organisation_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(company_id uuid, requests bigint, calls bigint, input_tokens bigint, output_tokens bigint, unfinished bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    u.company_id,
    count(*) filter (where u.finished_at is null or u.calls > 0),
    coalesce(sum(u.calls), 0),
    coalesce(sum(u.input_tokens), 0),
    coalesce(sum(u.output_tokens), 0),
    count(*) filter (where u.finished_at is null)
  from public.ai_usage u
  where u.organisation_id = p_organisation_id
    and u.started_at >= p_from
    and u.started_at < p_to
  group by rollup (u.company_id);
$function$;

revoke execute on function
  public.ai_usage_totals(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function
  public.ai_usage_totals(uuid, timestamptz, timestamptz) to service_role;

-- 9. The old helpers go -------------------------------------------------------
drop function public.can_view_project(uuid, uuid);
drop function public.media_object_project(text);
