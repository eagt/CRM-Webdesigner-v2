-- TEST-ONLY schema for the RLS helpers (P0.2a). Created by
-- tests/helpers/rls.ts before a test file runs and dropped afterwards. It is
-- not a migration and never ships. Its shape mirrors what P1.5 and P5.2 will
-- build: organisations, a per-organisation role in `memberships`, a
-- tenant-owned table carrying `organisation_id`, and role-checking helper
-- functions. See docs/testing.md for how this maps onto the real tables.

create table public.rls_fixture_orgs (
  id uuid primary key,
  name text not null
);

create table public.rls_fixture_memberships (
  organisation_id uuid not null references public.rls_fixture_orgs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'team', 'client')),
  primary key (organisation_id, user_id)
);

create table public.rls_fixture_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.rls_fixture_orgs (id) on delete cascade,
  title text not null
);

alter table public.rls_fixture_orgs enable row level security;
alter table public.rls_fixture_memberships enable row level security;
alter table public.rls_fixture_items enable row level security;

-- Mirrors the P5.3 helper idea: organisation first, then role.
create function public.rls_fixture_has_role(org uuid, roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rls_fixture_memberships m
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.role = any (roles)
  );
$$;

revoke execute on function public.rls_fixture_has_role(uuid, text[]) from public, anon;
grant execute on function public.rls_fixture_has_role(uuid, text[]) to authenticated;

create policy orgs_select on public.rls_fixture_orgs
  for select to authenticated
  using (public.rls_fixture_has_role(id, array['admin', 'team', 'client']));

create policy memberships_select on public.rls_fixture_memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.rls_fixture_has_role(organisation_id, array['admin'])
  );

create policy items_select on public.rls_fixture_items
  for select to authenticated
  using (public.rls_fixture_has_role(organisation_id, array['admin', 'team', 'client']));

create policy items_insert on public.rls_fixture_items
  for insert to authenticated
  with check (public.rls_fixture_has_role(organisation_id, array['admin', 'team']));

create policy items_update on public.rls_fixture_items
  for update to authenticated
  using (public.rls_fixture_has_role(organisation_id, array['admin', 'team']))
  with check (public.rls_fixture_has_role(organisation_id, array['admin', 'team']));

-- Only admins delete. Clients can never delete (CLAUDE.md).
create policy items_delete on public.rls_fixture_items
  for delete to authenticated
  using (public.rls_fixture_has_role(organisation_id, array['admin']));

notify pgrst, 'reload schema';
