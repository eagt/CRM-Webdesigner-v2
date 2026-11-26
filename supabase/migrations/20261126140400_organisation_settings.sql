-- P1.5a: organisation_settings.
--
-- One row per organisation holding what must not be hard-coded in the app: the
-- agency's public name and logo, the email sender, a support contact, feature
-- flags and limits. Nothing here is a site's content (that is the spec); this
-- is the agency's own configuration.
--
-- Tenancy: `organisation_id` is the primary key, so there is at most one row
-- per organisation, and it is a not-null foreign key to `organisations`
-- (ON DELETE RESTRICT, like every other foreign key).
--
-- Columns versus JSON: anything the database can check as a plain type is a
-- column. Feature flags and limits are two small jsonb objects, because new
-- flags and limits arrive often and a new key then needs no migration. The
-- database only checks their structure (an object, every flag a boolean, every
-- limit a whole number from 0 to 1,000,000). The key names are known to the
-- Zod schema in `src/crm/organisation-settings.ts`, which rejects any other
-- key. A missing key is fine: the app fills it from its defaults, so adding a
-- flag never breaks an existing row. The same defaults are written here as
-- column defaults; a test keeps the two in step.
--
-- Defaults and missing rows: a row is not needed for the app to work. Code
-- that finds no row uses its defaults (see `getOrganisationSettings`). Organisation
-- #1's row is created in `supabase/seed.sql`, not here, because organisation
-- #1 itself is (the hosted project needs both; see P1.5b).
--
-- Access: deliberately NOT granted yet, as for the P1.5 tables. RLS is on and
-- there are no policies; `anon` and `authenticated` have no privileges, and
-- only `service_role` (server-side code) can reach the table. The policies per
-- role belong to P5.3 (they need the memberships of P5.2). `service_role` gets
-- no DELETE: erasing an organisation is a reviewed one-off (P5.4a).

-- ---------------------------------------------------------------------------
-- email_address: a plain address (no display name, no angle brackets). Used
-- for the email sender and the support contact; P5 can reuse it for invites.
-- The pattern is deliberately conservative (letters, digits and `_+'-` with
-- single dots in the local part; a dotted domain with a letters-only ending).
-- The Zod schema uses the same pattern; a test checks the two agree.
-- A NULL passes a domain check, so nullability stays the column's decision.
-- ---------------------------------------------------------------------------

create domain public.email_address as text
  constraint email_address_format check (
    char_length(value) <= 254
    and value ~ '^[A-Za-z0-9_+''-]+(\.[A-Za-z0-9_+''-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$'
  );

-- ---------------------------------------------------------------------------
-- organisation_settings
-- ---------------------------------------------------------------------------

create table public.organisation_settings (
  organisation_id uuid primary key
    references public.organisations (id) on delete restrict,

  -- The name clients see (emails, review pages, exported README). Separate from
  -- `organisations.name`, which is the internal label.
  agency_name text not null,

  -- Where the logo lives in the media library: a path in Supabase Storage, under
  -- this organisation's own prefix `org/<organisation_id>/` (P4.4 owns the
  -- upload, the bucket and the storage policies). A path, never a URL.
  logo_path text,

  -- The "From" of transactional email (P6.5 sends it). Both are optional: with
  -- no address, email is not configured and nothing may be sent. With no name,
  -- the sender is shown as `agency_name`.
  email_sender_name text,
  email_sender_address public.email_address,

  support_email public.email_address,

  features jsonb not null default '{"clientTextEdits": false}'::jsonb,
  limits jsonb not null default '{"maxSites": 100, "maxUploadMb": 50}'::jsonb,

  -- Every check below that reads JSON is wrapped in coalesce(..., false): a
  -- missing key makes the expression NULL, and a CHECK that is NULL passes.
  constraint organisation_settings_agency_name_valid check (
    coalesce(
      btrim(agency_name) <> ''
      and char_length(agency_name) <= 100
      and agency_name !~ '[[:cntrl:]]',
      false
    )
  ),

  -- An email display name goes into a header: no control characters (header
  -- injection), no quotes or angle brackets (they would change the address).
  constraint organisation_settings_email_sender_name_valid check (
    email_sender_name is null
    or coalesce(
      btrim(email_sender_name) <> ''
      and char_length(email_sender_name) <= 100
      and email_sender_name !~ '[[:cntrl:]<>"]',
      false
    )
  ),

  -- Under this organisation's prefix, with something after it, no `.` or `..`
  -- segment, no backslash or control character. So a logo can never point at
  -- another organisation's files, whatever the application layer does.
  constraint organisation_settings_logo_path_valid check (
    logo_path is null
    or coalesce(
      char_length(logo_path) <= 500
      and starts_with(logo_path, 'org/' || organisation_id::text || '/')
      and char_length(logo_path)
        > char_length('org/' || organisation_id::text || '/')
      and logo_path !~ '(^|/)\.\.?(/|$)'
      and logo_path !~ '[[:cntrl:]\\]',
      false
    )
  ),

  constraint organisation_settings_features_valid check (
    coalesce(
      jsonb_typeof(features) = 'object'
      and octet_length(features::text) <= 2048
      and not jsonb_path_exists(
        features, '$.* ? (@.type() != "boolean")'
      ),
      false
    )
  ),

  constraint organisation_settings_limits_valid check (
    coalesce(
      jsonb_typeof(limits) = 'object'
      and octet_length(limits::text) <= 2048
      and not jsonb_path_exists(
        limits,
        '$.* ? (@.type() != "number" || @ < 0 || @ > 1000000 || @ != @.floor())'
      ),
      false
    )
  )
);

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.organisation_settings enable row level security;

-- No policies on purpose (P5.3 adds them). Remove every default privilege, then
-- grant the server-side role only what it needs. No DELETE, even for
-- `service_role` (see the header).
revoke all on table public.organisation_settings
  from anon, authenticated, service_role;

grant select, insert, update on table public.organisation_settings
  to service_role;
