drop table if exists public.rls_fixture_items;
drop table if exists public.rls_fixture_memberships;
drop table if exists public.rls_fixture_orgs;
drop function if exists public.rls_fixture_has_role(uuid, text[]);
notify pgrst, 'reload schema';
