-- Seed data for local development and tests. Runs after migrations on `pnpm db:reset`.

-- Organisation #1: the agency (P1.5). The fixed id is what organisation_settings
-- (P1.5a) and the tests refer to. `supabase db push` does not run this file, so
-- the hosted project needs the same row (see P1.5b in docs/tasks.md).
insert into public.organisations (id, name)
values ('00000000-0000-4000-8000-000000000001', 'Agency')
on conflict (id) do nothing;

-- Organisation #1's settings (P1.5a). Only the name is set; every other column
-- takes its default (no logo, email not configured, client text edits off).
-- Same as above: `supabase db push` does not run this file, so the hosted
-- project needs this row too (P1.5b). The app also works without it (it falls
-- back to its defaults), but the name shown to clients would then be the
-- organisation's internal name.
insert into public.organisation_settings (organisation_id, agency_name)
values ('00000000-0000-4000-8000-000000000001', 'Agency')
on conflict (organisation_id) do nothing;
