-- P6.2: comments from the people reviewing a site, pinned to a section (and
-- optionally a point on it), threaded, resolvable.
--
-- Additive: one new table. Nothing existing changes, so the running site works
-- before and after this migration.
--
-- What a comment is
--   * It belongs to a project and to one site of it, and records the VERSION of
--     the site the person was looking at. Section ids live inside the spec's
--     JSON, so `section_id` cannot be a foreign key: a comment on a section
--     that has since been removed stays, and the screen says so. The version
--     IS a foreign key (a comment cannot name a version that does not exist).
--   * A root comment may name a section (`section_id`), a page (`page_slug`)
--     and a point on the section (`point_x`, `point_y`, each 0 to 1 of its
--     width and height). With no section it is about the whole site.
--   * A reply has only a body and a parent. The parent must be a root comment
--     of the same site, so a thread is one level deep.
--   * Only a root comment can be resolved, and resolving is the one change a
--     comment can ever take.
--
-- Who may
--   * Read and write: everyone who may see the project (`can_view_project`),
--     which is the brief's "comment and leave notes: yes" for all three roles.
--     The author is the person's own id (a person cannot comment as someone
--     else) and must be a member of the organisation.
--   * Resolve and reopen: the same people, setting `resolved_by` to
--     themselves.
--   * Nobody deletes. There is no DELETE privilege for anyone, and a trigger
--     refuses TRUNCATE; the same trigger refuses to change anything but the
--     two resolve columns, even for `service_role` (a server bug cannot let a
--     comment be rewritten).

create table public.review_comments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  site_id uuid not null,
  -- The version of the site the author was looking at.
  version integer not null,
  parent_id uuid,
  section_id text,
  page_slug text,
  point_x numeric(5, 4),
  point_y numeric(5, 4),
  author_id uuid not null references auth.users (id) on delete restrict,
  body text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete restrict,

  constraint review_comments_id_site_key unique (id, site_id),
  constraint review_comments_body_valid
    check (length(btrim(body)) between 1 and 4000),
  constraint review_comments_section_id_valid
    check (section_id is null or section_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint review_comments_page_slug_valid
    check (page_slug is null or (length(page_slug) <= 200
      and page_slug !~ '[[:cntrl:]]')),
  constraint review_comments_version_valid check (version >= 1),
  -- A point is both coordinates, each inside the section.
  constraint review_comments_point_valid check (
    (point_x is null and point_y is null)
    or (point_x between 0 and 1 and point_y between 0 and 1)
  ),
  -- A point is a point ON a section.
  constraint review_comments_point_needs_section
    check (point_x is null or section_id is not null),
  -- A reply carries only its words.
  constraint review_comments_reply_is_plain check (
    parent_id is null
    or (section_id is null and page_slug is null and point_x is null
        and resolved_at is null and resolved_by is null)
  ),
  constraint review_comments_resolved_together
    check ((resolved_at is null) = (resolved_by is null)),

  constraint review_comments_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  constraint review_comments_site_same_project_fkey
    foreign key (site_id, project_id)
    references public.sites (id, project_id) on delete restrict,
  constraint review_comments_version_fkey
    foreign key (site_id, version)
    references public.site_versions (site_id, version) on delete restrict,
  constraint review_comments_author_member_fkey
    foreign key (organisation_id, author_id)
    references public.memberships (organisation_id, user_id)
    on delete restrict,
  -- A reply's parent is a comment of the same site.
  constraint review_comments_parent_same_site_fkey
    foreign key (parent_id, site_id)
    references public.review_comments (id, site_id) on delete restrict
);

create index review_comments_site_idx
  on public.review_comments (site_id, created_at);
create index review_comments_project_idx
  on public.review_comments (project_id, created_at);
create index review_comments_org_idx
  on public.review_comments (organisation_id);
create index review_comments_parent_idx
  on public.review_comments (parent_id) where parent_id is not null;

-- A reply's parent must itself be a root comment (a thread is one level deep).
-- (That the version exists, the site is the project's and the author is a
-- member of the organisation are foreign keys above.)
create function public.review_comments_check_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_parent uuid;
begin
  if new.parent_id is not null then
    select c.parent_id into parent_parent
    from public.review_comments c
    where c.id = new.parent_id and c.site_id = new.site_id;
    if parent_parent is not null then
      raise exception 'a reply must answer a root comment, not another reply'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger review_comments_check_insert
  before insert on public.review_comments
  for each row execute function public.review_comments_check_insert();

-- Resolving is the only change a comment can take: everything else is fixed,
-- whoever writes (the owner and `service_role` included).
create function public.review_comments_resolve_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'review_comments cannot be deleted: % is not allowed', tg_op
      using errcode = '42501';
  end if;
  if (new.id, new.organisation_id, new.project_id, new.site_id, new.version,
      new.parent_id, new.section_id, new.page_slug, new.point_x, new.point_y,
      new.author_id, new.body, new.created_at)
     is distinct from
     (old.id, old.organisation_id, old.project_id, old.site_id, old.version,
      old.parent_id, old.section_id, old.page_slug, old.point_x, old.point_y,
      old.author_id, old.body, old.created_at) then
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
$$;

create trigger review_comments_resolve_only
  before update or delete on public.review_comments
  for each row execute function public.review_comments_resolve_only();

create trigger review_comments_no_truncate
  before truncate on public.review_comments
  for each statement execute function public.review_comments_resolve_only();

alter table public.review_comments enable row level security;

revoke all on table public.review_comments from anon, authenticated, service_role;
grant select, insert on table public.review_comments
  to authenticated, service_role;
grant update (resolved_at, resolved_by) on table public.review_comments
  to authenticated, service_role;

create policy review_comments_select on public.review_comments
  for select to authenticated
  using (public.can_view_project(organisation_id, project_id));

create policy review_comments_insert on public.review_comments
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.can_view_project(organisation_id, project_id)
  );

create policy review_comments_resolve on public.review_comments
  for update to authenticated
  using (
    parent_id is null
    and public.can_view_project(organisation_id, project_id)
  )
  with check (
    parent_id is null
    and public.can_view_project(organisation_id, project_id)
    and (resolved_by is null or resolved_by = (select auth.uid()))
  );
