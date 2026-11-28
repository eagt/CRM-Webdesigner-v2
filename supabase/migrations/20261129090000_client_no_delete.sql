-- P5.4: a client can never delete content, enforced in the database.
--
-- What already holds (P5.3): no role has DELETE on any content table, and no
-- policy lets a person's session write a version at all. This migration adds
-- the guard that does not depend on grants or on which key wrote the row: it
-- fires for `service_role` too, so a server action with a bug, or a future
-- code path, cannot let a client remove content.
--
-- Deleting content happens by saving a NEW version that no longer has
-- something the version before it had (history itself is immutable). So the
-- guard is on `site_versions`: when the author of a new version is a client of
-- the site's organisation, nothing the previous version held may be missing
-- from the new one:
--   * pages, sections (by id), media items, galleries, blog posts and forms
--     (by id), and
--   * navigation links (header and footer): no fewer than before. They have no
--     id, so the guard counts them. A client can still add, reorder, rename
--     and retype everything that remains.
-- A first version has nothing before it and is allowed (a client completing
-- the questionnaire, P5.9). Restoring an older version is a new version too,
-- so it is refused for a client when it would drop anything: the brief gives
-- clients no restore either.
--
-- Not covered here, on purpose: which fields a client may change (the opt-in
-- text-only rule and the pending state are later work), and what a TEAM member
-- may remove (capabilities and section grants, P5.5).
--
-- Also here: a client can never hold the `delete` capability. P5.3's policy
-- refuses an admin's session; these triggers also refuse the server's own
-- writes, and a person who already holds the right cannot become a client.

-- The ids of everything a client must not be able to drop, as 'kind:id'.
create function public.spec_content_keys(spec jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  with
  pages as (
    select p
    from jsonb_array_elements(
      case when jsonb_typeof(spec -> 'pages') = 'array'
           then spec -> 'pages' else '[]'::jsonb end) as p
  ),
  keys as (
    select 'page:' || (p ->> 'id') as k from pages
    union all
    select 'section:' || (s ->> 'id')
    from pages,
         jsonb_array_elements(
           case when jsonb_typeof(p -> 'sections') = 'array'
                then p -> 'sections' else '[]'::jsonb end) as s
    union all
    select 'media:' || (m ->> 'id')
    from jsonb_array_elements(
      case when jsonb_typeof(spec -> 'mediaLibrary') = 'array'
           then spec -> 'mediaLibrary' else '[]'::jsonb end) as m
    union all
    select 'gallery:' || (g ->> 'id')
    from jsonb_array_elements(
      case when jsonb_typeof(spec -> 'galleries') = 'array'
           then spec -> 'galleries' else '[]'::jsonb end) as g
    union all
    select 'post:' || (b ->> 'id')
    from jsonb_array_elements(
      case when jsonb_typeof(spec #> '{blog,posts}') = 'array'
           then spec #> '{blog,posts}' else '[]'::jsonb end) as b
    union all
    select 'form:' || (f ->> 'id')
    from jsonb_array_elements(
      case when jsonb_typeof(spec -> 'forms') = 'array'
           then spec -> 'forms' else '[]'::jsonb end) as f
  )
  select coalesce(array_agg(k), '{}'::text[]) from keys where k is not null;
$$;

-- How many links a navigation list holds (0 when missing or not a list).
create function public.spec_nav_count(spec jsonb, list text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(spec #> array['navigation', list]) = 'array'
              then jsonb_array_length(spec #> array['navigation', list])
              else 0 end;
$$;

create function public.site_versions_client_no_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author_role text;
  before_spec jsonb;
begin
  select m.role into author_role
  from public.memberships m
  where m.organisation_id = new.organisation_id
    and m.user_id = new.author_id;
  if author_role is distinct from 'client' then
    return new;
  end if;

  select v.spec into before_spec
  from public.site_versions v
  where v.site_id = new.site_id
    and v.version < new.version
  order by v.version desc
  limit 1;
  -- A first version has nothing to lose.
  if before_spec is null then
    return new;
  end if;

  if exists (
    select 1
    from unnest(public.spec_content_keys(before_spec)) as old_key
    where old_key <> all (public.spec_content_keys(new.spec))
  )
  or public.spec_nav_count(new.spec, 'header')
       < public.spec_nav_count(before_spec, 'header')
  or public.spec_nav_count(new.spec, 'footer')
       < public.spec_nav_count(before_spec, 'footer')
  then
    raise exception 'a client cannot delete content: this version removes something the previous one had'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.site_versions_client_no_delete()
  from public, anon, authenticated;
revoke execute on function public.spec_content_keys(jsonb),
  public.spec_nav_count(jsonb, text) from public, anon, authenticated;

create trigger site_versions_client_no_delete
  before insert on public.site_versions
  for each row execute function public.site_versions_client_no_delete();

-- ---------------------------------------------------------------------------
-- A client never holds the `delete` capability.
-- ---------------------------------------------------------------------------

create function public.capability_grants_no_client_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.capability = 'delete'
    and public.member_role(new.organisation_id, new.user_id) = 'client' then
    raise exception 'a client can never be given the right to delete'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.capability_grants_no_client_delete()
  from public, anon, authenticated;

create trigger capability_grants_no_client_delete
  before insert or update on public.capability_grants
  for each row execute function public.capability_grants_no_client_delete();

create function public.memberships_no_client_with_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'client' and exists (
    select 1
    from public.capability_grants g
    where g.organisation_id = new.organisation_id
      and g.user_id = new.user_id
      and g.capability = 'delete'
  ) then
    raise exception 'a person who may delete cannot become a client: take the right away first'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.memberships_no_client_with_delete()
  from public, anon, authenticated;

create trigger memberships_no_client_with_delete
  before update of role on public.memberships
  for each row execute function public.memberships_no_client_with_delete();
