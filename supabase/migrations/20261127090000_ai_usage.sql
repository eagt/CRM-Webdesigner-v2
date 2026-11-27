-- P3.7: ai_usage, the log of AI requests and what they cost, and the limits
-- that read it.
--
-- One row per generation REQUEST (a whole site, or one section), not per call
-- to the model: the row says which organisation, project and site, who asked,
-- how many model calls were made and how many tokens they used. It stores
-- counts only. Never a prompt, an answer or generated text: that is the site's
-- content and it lives in `site_versions`.
--
-- Why a row is written BEFORE the AI is called (a "reservation"), and finished
-- afterwards: the limit check must hold when two tabs ask at once. The server
-- reads the totals, inserts its own row, reads the totals again (now with the
-- other tab's row, if it has one) and cancels its own row if a limit is
-- passed. Two requests can never both pass, because each one commits its own
-- row before it looks for the other's. A request still in flight counts with
-- `reserved_tokens` (an estimate) until it is finished with the real numbers.
-- A request that never finished (the server died) keeps counting its estimate
-- for good: it may have spent the tokens, and the safe side is to assume so.
-- A cancelled request (`finished_at` set, `calls = 0`) is not counted at all.
--
-- Size, against the Supabase Free plan (checked 2026-11-27, see docs/tasks.md):
-- a row is about 100 bytes plus its two indexes, so roughly 300 bytes in all.
-- The daily request limit (100 by default) caps what one organisation can add:
-- 100 x 365 x 300 bytes is about 11 MB a year, against the 500 MB database
-- quota that the whole organisation shares with every other table. Nothing here
-- deletes rows, and nothing needs to for years; a yearly roll-up is a reviewed
-- one-off if it ever matters.
--
-- Tenancy: `organisation_id` is not null, and the composite foreign keys make
-- the database refuse a project of another organisation, a site of another
-- organisation, and a site that belongs to another project.
--
-- Access: deliberately NOT granted yet, as for every table since P1.5. RLS is
-- on and there are no policies; `anon` and `authenticated` have no privileges.
-- Only `service_role` (server-side code) can reach it, and only to read, insert
-- and finish a row (below). The policies belong to P5.3. No DELETE for anyone.

-- A site must be able to be the target of a foreign key that also names its
-- project, so a usage row cannot say "site A, project B".
alter table public.sites
  add constraint sites_id_project_id_key unique (id, project_id);

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null
    references public.organisations (id) on delete restrict,
  project_id uuid not null,
  -- Null only while a first write is still creating the site: it is set when
  -- the request is finished (once; see the trigger).
  site_id uuid,
  -- Who asked. An `auth.users` id, like `site_versions.author_id`. Not indexed:
  -- users are never deleted (RESTRICT), so nothing looks a row up by author.
  author_id uuid not null references auth.users (id) on delete restrict,
  kind text not null,
  -- Set by the server's clock, so the windows the limits use and the stamps
  -- they read come from one clock. The default is only a safety net.
  started_at timestamptz not null default now(),
  -- Null while the request is in flight.
  finished_at timestamptz,
  -- What an unfinished request counts as, in tokens (an estimate).
  reserved_tokens integer not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  -- Model calls that reached the API and answered (0 for a cancelled request).
  calls integer not null default 0,
  constraint ai_usage_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  constraint ai_usage_site_same_organisation_fkey
    foreign key (site_id, organisation_id)
    references public.sites (id, organisation_id) on delete restrict,
  constraint ai_usage_site_same_project_fkey
    foreign key (site_id, project_id)
    references public.sites (id, project_id) on delete restrict,
  constraint ai_usage_kind_valid check (kind in ('create', 'all', 'section')),
  -- Plain whole numbers in a sane range, so a bug cannot write a number that
  -- poisons every later sum. (No finished_at >= started_at check: two servers'
  -- clocks can differ by a moment, and a failed finish would lose the tokens.)
  constraint ai_usage_reserved_tokens_range
    check (reserved_tokens between 0 and 1000000),
  constraint ai_usage_input_tokens_range
    check (input_tokens between 0 and 100000000),
  constraint ai_usage_output_tokens_range
    check (output_tokens between 0 and 100000000),
  constraint ai_usage_calls_range check (calls between 0 and 100),
  -- A request that is still running has used nothing yet.
  constraint ai_usage_unfinished_is_empty check (
    finished_at is not null
    or (input_tokens = 0 and output_tokens = 0 and calls = 0)
  )
);

-- The limits count a whole organisation over a day or a month, and one site
-- over an hour. The project index serves the composite foreign key and the
-- per-project sums.
create index ai_usage_organisation_started_idx
  on public.ai_usage (organisation_id, started_at);
create index ai_usage_site_started_idx
  on public.ai_usage (site_id, started_at) where site_id is not null;
create index ai_usage_project_idx
  on public.ai_usage (project_id, organisation_id);

-- A row can be finished once and then never changes. An update may only set
-- `finished_at`, the token counts and the calls, and `site_id` from null to a
-- value; everything else (who, which project, when it started, the kind, the
-- estimate) is fixed at insert. Fires for every role, including the table
-- owner, which bypasses privileges.
create function public.ai_usage_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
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
    or new.project_id is distinct from old.project_id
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
$$;

revoke execute on function public.ai_usage_guard_update()
  from public, anon, authenticated;

create trigger ai_usage_guard_update
  before update on public.ai_usage
  for each row execute function public.ai_usage_guard_update();

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.ai_usage enable row level security;

revoke all on table public.ai_usage from anon, authenticated, service_role;

grant select, insert on table public.ai_usage to service_role;
-- Only the result of a request can be written afterwards (the trigger above
-- allows it once).
grant update (site_id, finished_at, input_tokens, output_tokens, calls)
  on table public.ai_usage to service_role;

-- ---------------------------------------------------------------------------
-- ai_usage_snapshot: what the limits need, in one round trip.
--
-- The window starts are passed in (they come from the server's clock, and the
-- window rules live in `src/crm/ai-limits.ts`, where they are unit-tested), and
-- `p_exclude_id` (optional) leaves the caller's own row out. A request counts if it is
-- still running or made at least one call (a cancelled request does not).
-- Tokens count what a finished request used and what an unfinished one
-- reserved. Called for a site that is not known yet (`p_site_id` null), the
-- two site numbers are 0.
-- ---------------------------------------------------------------------------

create function public.ai_usage_snapshot(
  p_organisation_id uuid,
  p_day_start timestamptz,
  p_month_start timestamptz,
  p_hour_start timestamptz,
  p_stale_before timestamptz,
  p_site_id uuid default null,
  p_exclude_id uuid default null
)
returns table (
  day_requests bigint,
  month_tokens bigint,
  site_hour_requests bigint,
  site_in_flight bigint
)
language sql
stable
set search_path = ''
as $$
  select
    (select count(*)
       from public.ai_usage u
      where u.organisation_id = p_organisation_id
        and u.started_at >= p_day_start
        and u.id is distinct from p_exclude_id
        and (u.finished_at is null or u.calls > 0)),
    (select coalesce(sum(
              case when u.finished_at is null
                   then u.reserved_tokens
                   else u.input_tokens + u.output_tokens end), 0)
       from public.ai_usage u
      where u.organisation_id = p_organisation_id
        and u.started_at >= p_month_start
        and u.id is distinct from p_exclude_id),
    (select count(*)
       from public.ai_usage u
      where p_site_id is not null
        and u.organisation_id = p_organisation_id
        and u.site_id = p_site_id
        and u.started_at >= p_hour_start
        and u.id is distinct from p_exclude_id
        and (u.finished_at is null or u.calls > 0)),
    (select count(*)
       from public.ai_usage u
      where p_site_id is not null
        and u.organisation_id = p_organisation_id
        and u.site_id = p_site_id
        and u.finished_at is null
        and u.started_at >= p_stale_before
        and u.id is distinct from p_exclude_id);
$$;

-- ---------------------------------------------------------------------------
-- ai_usage_totals: what was used in a period, per project and in all.
--
-- One row per project that has requests in [p_from, p_to), plus one row with a
-- null `project_id` for the whole organisation (always present, with zeros
-- when there was nothing). `requests` leaves out cancelled requests. Tokens and
-- calls are what finished requests used; `unfinished` says how many requests
-- never reported (their tokens are unknown, so they are not in the sums).
-- ---------------------------------------------------------------------------

create function public.ai_usage_totals(
  p_organisation_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table (
  project_id uuid,
  requests bigint,
  calls bigint,
  input_tokens bigint,
  output_tokens bigint,
  unfinished bigint
)
language sql
stable
set search_path = ''
as $$
  select
    u.project_id,
    count(*) filter (where u.finished_at is null or u.calls > 0),
    coalesce(sum(u.calls), 0),
    coalesce(sum(u.input_tokens), 0),
    coalesce(sum(u.output_tokens), 0),
    count(*) filter (where u.finished_at is null)
  from public.ai_usage u
  where u.organisation_id = p_organisation_id
    and u.started_at >= p_from
    and u.started_at < p_to
  group by rollup (u.project_id);
$$;

-- Like create_site(): Postgres makes a function executable by PUBLIC, and
-- Supabase's default privileges grant it to anon, authenticated and
-- service_role as well, so revoke all of them and grant service_role only.
revoke execute on function
  public.ai_usage_snapshot(uuid, timestamptz, timestamptz, timestamptz, timestamptz, uuid, uuid),
  public.ai_usage_totals(uuid, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

grant execute on function
  public.ai_usage_snapshot(uuid, timestamptz, timestamptz, timestamptz, timestamptz, uuid, uuid),
  public.ai_usage_totals(uuid, timestamptz, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- The limits' defaults (P1.5a keeps the column default and the defaults in
-- code in step; a test compares them). Three new limits, and the two that
-- were already there. Rows that already exist take the default in code for
-- the new keys, so nothing is rewritten.
-- ---------------------------------------------------------------------------

alter table public.organisation_settings
  alter column limits set default '{
    "maxSites": 100,
    "maxUploadMb": 50,
    "aiRequestsPerDay": 100,
    "aiTokensPerMonth": 500000,
    "aiSiteRequestsPerHour": 10
  }'::jsonb;
