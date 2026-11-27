-- P3.7a: ai_provider_settings, which AI service an organisation uses.
--
-- One row per organisation, or none: with no row the app uses the Claude key
-- from the environment (`ANTHROPIC_API_KEY`), as before. A row says "use Claude
-- with this key" or "use this OpenAI-compatible service" (OpenRouter, Groq,
-- Ollama, ...), with its address and model.
--
-- The KEY is the only secret here. It is stored encrypted by the app
-- (AES-256-GCM, `src/crm/secret-box.ts`; the encryption secret lives in the
-- server environment, never in the database), so a database dump or a read of
-- this table does not reveal it. The database only checks the shape of what the
-- app writes. `key_hint` holds the last four characters so a screen can say
-- "key ending in ...a1b2" without decrypting. No key is stored for a service on
-- the same machine that needs none.
--
-- Tenancy: `organisation_id` is the primary key (one choice per organisation)
-- and a not-null foreign key, ON DELETE RESTRICT, like every other table.
--
-- Access: as for every table until P5.3, RLS is on with no policies and
-- `anon` and `authenticated` have no privileges; only `service_role` (server
-- code) can reach it. Unlike the content tables, `service_role` MAY delete a
-- row: this is configuration, not history, and "remove the key" must really
-- remove the ciphertext. Nothing else can read the key column from a browser.

create table public.ai_provider_settings (
  organisation_id uuid primary key
    references public.organisations (id) on delete restrict,
  kind text not null,
  -- Only for `openai_compatible`: the address without `/chat/completions`.
  -- The app validates it (https, no private network); the database keeps it
  -- bounded and present exactly when it is needed.
  base_url text,
  -- Required for `openai_compatible`; optional for `claude` (default model).
  model text,
  -- `v1:<iv>:<tag>:<ciphertext>`, base64 parts. Null when there is no key.
  encrypted_key text,
  key_hint text,
  updated_by uuid not null references auth.users (id) on delete restrict,
  updated_at timestamptz not null default now(),
  constraint ai_provider_settings_kind_valid
    check (kind in ('claude', 'openai_compatible')),
  constraint ai_provider_settings_base_url_matches_kind check (
    (kind = 'openai_compatible'
      and base_url is not null
      and char_length(base_url) between 1 and 300)
    or (kind = 'claude' and base_url is null)
  ),
  constraint ai_provider_settings_model_valid check (
    (model is null and kind = 'claude')
    or (model is not null
      and char_length(model) between 1 and 200
      and model !~ '[[:space:][:cntrl:]]')
  ),
  constraint ai_provider_settings_key_valid check (
    (encrypted_key is null and key_hint is null)
    -- `encrypted_key is not null` is explicit: a NULL inside a CHECK passes.
    or (encrypted_key is not null
      and encrypted_key ~ '^v1:[A-Za-z0-9+/=_-]+:[A-Za-z0-9+/=_-]+:[A-Za-z0-9+/=_-]+$'
      and char_length(encrypted_key) <= 2000
      and key_hint is not null
      and char_length(key_hint) between 1 and 4)
  ),
  -- Claude is billed by key: a Claude row without a key is useless.
  constraint ai_provider_settings_claude_has_key
    check (kind <> 'claude' or encrypted_key is not null)
);

alter table public.ai_provider_settings enable row level security;

revoke all on table public.ai_provider_settings from anon, authenticated, service_role;
grant select, insert, update, delete
  on table public.ai_provider_settings to service_role;
