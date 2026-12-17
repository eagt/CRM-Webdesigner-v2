-- X.26: the email outbox timer, inside the database.
--
-- Every 15 minutes pg_cron calls private.drain_email_outbox(), which POSTs to
-- the app's /api/email/drain through pg_net. It replaces a scheduled GitHub
-- Actions workflow, which would not fit a private repo's free minutes.
--
-- Two Vault secrets, created by hand on the hosted project and never in a file
-- (docs/deployment.md, "Outbox timer"):
--   outbox_drain_url     the app's address, https://...
--   outbox_drain_secret  the same value as OUTBOX_DRAIN_SECRET on Vercel
-- Without both, or with an address that is not https, the function does
-- nothing, so a local database never calls anything.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Not in the API's exposed schemas, and no role but the owner may enter it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create function private.drain_email_outbox()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  app_url text;
  secret text;
begin
  select decrypted_secret into app_url
  from vault.decrypted_secrets where name = 'outbox_drain_url';
  select decrypted_secret into secret
  from vault.decrypted_secrets where name = 'outbox_drain_secret';

  if app_url is null or app_url !~ '^https://' or coalesce(secret, '') = '' then
    return null;
  end if;

  return net.http_post(
    url := pg_catalog.rtrim(app_url, '/') || '/api/email/drain',
    body := '{}'::jsonb,
    headers := pg_catalog.jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || secret
    ),
    timeout_milliseconds := 55000
  );
end;
$$;

revoke execute on function private.drain_email_outbox()
  from public, anon, authenticated, service_role;

select cron.schedule(
  'email-outbox-drain',
  '7,22,37,52 * * * *',
  'select private.drain_email_outbox()'
);
