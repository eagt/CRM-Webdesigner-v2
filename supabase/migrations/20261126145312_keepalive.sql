-- P1.5c: keepalive().
--
-- A Supabase Free project is paused after about a week of low activity. A
-- scheduled GitHub Actions workflow (.github/workflows/supabase-keepalive.yml)
-- calls this function through the REST API (POST /rest/v1/rpc/keepalive) every
-- 3 days, so the request reaches Postgres and runs a real query.
--
-- The function reads nothing and writes nothing: it returns the server time.
-- It does not touch any table, so it needs no table privilege, and it is
-- `security invoker` (the default) so it cannot be used to read more than the
-- caller already can. Nothing in the project depends on it.
--
-- Who may call it: the `anon` role only. That is the role the publishable key
-- maps to when no user is signed in. Postgres makes a new function executable
-- by PUBLIC, and Supabase's default privileges also grant it to `anon`,
-- `authenticated` and `service_role`, so every one of them is revoked first
-- and `anon` is granted explicitly (the hosted project has automatic grants
-- off, and this does not depend on either default). A signed-in user
-- (`authenticated`) and the secret key (`service_role`) cannot call it.

create function public.keepalive()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select pg_catalog.now();
$$;

revoke execute on function public.keepalive()
  from public, anon, authenticated, service_role;

grant execute on function public.keepalive() to anon;
