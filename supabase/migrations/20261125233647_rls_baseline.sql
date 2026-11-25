-- P0.4: RLS baseline.
--
-- Every table created in the `public` schema from now on has row-level
-- security enabled the moment it is created. With RLS on and no policy, the
-- `anon` and `authenticated` roles can read and write nothing: deny by
-- default. A table only becomes reachable when a later migration adds an
-- explicit policy for it.
--
-- This event trigger is a safety net. Migrations should still say
-- `alter table ... enable row level security` themselves, so the intent is
-- visible in review. The integration test `tests/integration/rls-baseline`
-- fails if any table in `public` ends up with RLS off (for example through a
-- later `disable row level security`).

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
      and schema_name = 'public'
  loop
    execute format(
      'alter table if exists %s enable row level security',
      cmd.object_identity
    );
  end loop;
end;
$$;

-- Not callable through the API; only the event trigger runs it.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

drop event trigger if exists rls_auto_enable;
create event trigger rls_auto_enable
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();
