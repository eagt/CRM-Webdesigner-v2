-- P6.5: transactional email. A queue (the "outbox"): a notification is written
-- as a row, rendered and ready to send, in the same request that caused it;
-- a worker then sends it later and records the result, so sending never blocks
-- a user's request and a failed send is retried. Additive: one table and one
-- function, nothing existing is touched.
--
-- What a row holds, and what it does not:
--   * the finished message (`subject`, `html`, `text_body`), rendered by our
--     own templates before any provider is called, and the sender (`from_*`),
--     taken from `organisation_settings` when the row was written;
--   * the recipient as a person (`recipient_user_id`), NOT as an address: the
--     address is read from Auth when the message is sent, so no address is
--     copied into this table, and a person who is later erased (the account
--     is deleted) has no address to send to and the row ends as `failed`.
-- No foreign keys: this is an operational log, and a row must never block the
-- erasure or deletion of a project, an organisation or a person.
--
-- `source_id` is the review step or comment that caused the email; with the
-- recipient and the kind it is unique, so a retried request cannot queue the
-- same email twice.

create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null,
  source_id uuid not null,
  recipient_user_id uuid not null,
  from_name text not null,
  from_address public.email_address not null,
  subject text not null,
  html text not null,
  text_body text not null,
  status text not null default 'pending',
  attempts integer not null default 0,
  -- When the row may next be picked up. While a row is `sending` this is the
  -- end of its lease: a worker that died leaves the row to be picked up again.
  next_attempt_at timestamptz not null default now(),
  last_error text,
  provider_message_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,

  constraint email_outbox_kind_valid check (kind in (
    'review_requested', 'comment_added', 'review_approved', 'changes_requested'
  )),
  constraint email_outbox_status_valid check (
    status in ('pending', 'sending', 'sent', 'failed')
  ),
  constraint email_outbox_attempts_valid check (attempts >= 0),
  constraint email_outbox_subject_valid check (
    char_length(subject) between 1 and 300 and subject !~ '[[:cntrl:]]'
  ),
  constraint email_outbox_from_name_valid check (
    char_length(from_name) between 1 and 100 and from_name !~ '[[:cntrl:]<>"]'
  ),
  constraint email_outbox_body_size check (
    char_length(html) <= 200000 and char_length(text_body) <= 100000
  ),
  constraint email_outbox_last_error_size check (
    last_error is null or char_length(last_error) <= 500
  ),
  constraint email_outbox_sent_together check (
    (status = 'sent') = (sent_at is not null)
  ),
  constraint email_outbox_once unique (source_id, recipient_user_id, kind)
);

-- What the worker asks for: rows that are due.
create index email_outbox_due_idx
  on public.email_outbox (next_attempt_at)
  where status in ('pending', 'sending');
create index email_outbox_org_idx on public.email_outbox (organisation_id);

-- Take up to `batch_size` due rows for sending. One statement, so two workers
-- never get the same row (`skip locked`). A row that has used all its
-- `max_attempts` and is due again (its lease ran out, or it failed its last
-- try) is closed as `failed` instead of being handed out.
create function public.claim_email_outbox(
  batch_size integer,
  max_attempts integer,
  lease_seconds integer
)
returns setof public.email_outbox
language plpgsql
set search_path = ''
as $$
begin
  if batch_size < 1 or batch_size > 100
     or max_attempts < 1 or max_attempts > 20
     or lease_seconds < 10 or lease_seconds > 3600 then
    raise exception 'claim_email_outbox: argument out of range'
      using errcode = '22023';
  end if;

  update public.email_outbox o
  set status = 'failed',
      last_error = coalesce(o.last_error, 'gave up: no attempts left')
  where o.status in ('pending', 'sending')
    and o.attempts >= max_attempts
    and o.next_attempt_at <= now();

  return query
  update public.email_outbox o
  set status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + make_interval(secs => lease_seconds)
  where o.id in (
    select d.id
    from public.email_outbox d
    where d.status in ('pending', 'sending')
      and d.attempts < max_attempts
      and d.next_attempt_at <= now()
    order by d.next_attempt_at, d.created_at
    limit batch_size
    for update skip locked
  )
  returning o.*;
end;
$$;

alter table public.email_outbox enable row level security;

-- Server only: no policy and no privilege for `anon` or `authenticated`, so no
-- signed-in person can read a queued message (which holds another person's
-- comment) or queue one.
revoke all on table public.email_outbox from anon, authenticated, service_role;
grant select, insert, update, delete on table public.email_outbox
  to service_role;

revoke execute on function public.claim_email_outbox(integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.claim_email_outbox(integer, integer, integer)
  to service_role;
