-- P3.7b: harden the stored AI service key (ai_provider_settings, P3.7a).
--
-- 1. A new stored form, `v2:<key id>:<iv>:<tag>:<ciphertext>` (base64url, no
--    padding). The key id names the encryption secret that sealed the value,
--    so the secret can be rotated: the app decrypts with the previous secret
--    and writes the value again with the new one (`src/crm/secret-box.ts`).
--    The value is also bound to the organisation, the kind and the address of
--    the service, so a key cannot follow a change of address to another
--    server: a changed `base_url` makes the stored key undecryptable. The
--    database checks the exact lengths: an IV of 12 bytes (16 characters), a
--    tag of 16 bytes (22 characters) and a key id of 6 bytes (8 characters).
--
--    Nothing wrote this table before this migration (the settings screen is
--    P5.6), so no `v1` value should exist. If one does, the migration stops
--    instead of leaving a key that can no longer be read: save it again with
--    the earlier release, or remove the row, and run the migration again.
--
-- 2. `key_hint` (the last four characters, shown as "key ending in ...") is now
--    optional with a key: the app leaves it out for a short key, where four
--    characters would give away too much. When present it is exactly four.
--
-- 3. `has_key`, a generated column, so a screen can say whether there is a key
--    without reading the ciphertext at all.
--
-- Privileges are unchanged: `service_role` only, RLS on, no policies. The new
-- column is covered by the existing table grant.

do $$
begin
  if exists (
    select 1 from public.ai_provider_settings
    where encrypted_key is not null and encrypted_key not like 'v2:%'
  ) then
    raise exception
      'ai_provider_settings holds a key in the old v1 form; save it again or remove the row before this migration (P3.7b)';
  end if;
end;
$$;

alter table public.ai_provider_settings
  drop constraint ai_provider_settings_key_valid;

alter table public.ai_provider_settings
  add constraint ai_provider_settings_key_valid check (
    (encrypted_key is null and key_hint is null)
    -- `encrypted_key is not null` is explicit: a NULL inside a CHECK passes.
    or (encrypted_key is not null
      and encrypted_key ~ '^v2:[A-Za-z0-9_-]{8}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$'
      and char_length(encrypted_key) <= 2000
      and (key_hint is null or char_length(key_hint) = 4))
  );

alter table public.ai_provider_settings
  add column has_key boolean generated always as (encrypted_key is not null) stored;
