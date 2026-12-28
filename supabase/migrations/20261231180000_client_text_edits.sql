-- P11.5: a client's text edits, held as pending changes (opt-in per company).
--
-- Additive: one new column with a default and one new table. The running site
-- works before and after this migration.
--
-- The opt-in
--   * `companies.client_text_edits`: off by default. Nobody but the server
--     writes it (`authenticated` can still update `name` only), and the server
--     lets only an administrator of the organisation do so.
--
-- What a pending change is
--   * One text of one section of a site: the section id, the path of the text
--     in the section's content (`items.0.title`), the words as they were
--     (`before_text`), the words the client sent (`after_text`) and the version
--     of the site the words were read from (`base_version`). The section id
--     lives inside the spec's JSON, so it is not a foreign key; the version is.
--   * It changes nothing on the site. Approving it (P11.6) is what writes a
--     new version.
--   * Status: `pending`, then once `approved` or `rejected` (with who, when and
--     an optional note for the client), or `superseded` when the client sends
--     new words for the same text before anyone decides. A decision is final.
--
-- Who may
--   * Read: everyone who may see the company (`can_view_company`).
--   * Write: the server only (`service_role`). No signed-in person has an
--     insert, update or delete privilege, so no policy exists for them. The
--     server checks the role (a client), the text (words only) and the site.
--   * The database still refuses a change for a company that has not opted
--     in, whoever writes; refuses to rewrite anything but the decision
--     columns; and refuses delete and truncate (the test cleanup switches the
--     trigger off inside one transaction, as for the review tables).

alter table public.companies
  add column client_text_edits boolean not null default false;

create table public.text_edits (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  site_id uuid not null,
  -- The version of the site the words were read from.
  base_version integer not null,
  section_id text not null,
  path text not null,
  before_text text not null,
  after_text text not null,
  author_id uuid not null references auth.users (id) on delete restrict,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete restrict,
  decided_at timestamptz,
  decision_note text,

  constraint text_edits_section_id_valid
    check (section_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint text_edits_path_valid
    check (length(path) <= 200
      and path ~ '^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)*$'),
  constraint text_edits_before_valid
    check (length(before_text) between 1 and 4000),
  constraint text_edits_after_valid
    check (length(btrim(after_text)) >= 1 and length(after_text) <= 4000),
  constraint text_edits_base_version_valid check (base_version >= 1),
  constraint text_edits_status_valid
    check (status in ('pending', 'approved', 'rejected', 'superseded')),
  -- Only a decision (approved or rejected) names who decided and when.
  constraint text_edits_decision_valid check (
    (status in ('approved', 'rejected'))
      = (decided_by is not null and decided_at is not null)
    and (decided_by is null) = (decided_at is null)
  ),
  constraint text_edits_note_valid check (
    decision_note is null
    or (status in ('approved', 'rejected')
        and length(btrim(decision_note)) between 1 and 2000)
  ),

  constraint text_edits_company_same_organisation_fkey
    foreign key (company_id, organisation_id)
    references public.companies (id, organisation_id) on delete restrict,
  constraint text_edits_site_same_company_fkey
    foreign key (site_id, company_id)
    references public.sites (id, company_id) on delete restrict,
  constraint text_edits_version_fkey
    foreign key (site_id, base_version)
    references public.site_versions (site_id, version) on delete restrict,
  constraint text_edits_author_member_fkey
    foreign key (organisation_id, author_id)
    references public.memberships (organisation_id, user_id)
    on delete restrict,
  constraint text_edits_decider_member_fkey
    foreign key (organisation_id, decided_by)
    references public.memberships (organisation_id, user_id)
    on delete restrict
);

create index text_edits_company_idx
  on public.text_edits (company_id, created_at desc);
create index text_edits_site_pending_idx
  on public.text_edits (site_id, section_id, path) where status = 'pending';
create index text_edits_org_idx on public.text_edits (organisation_id);
create index text_edits_author_idx on public.text_edits (author_id);

-- A new pending change needs the company to have opted in, and starts pending.
create function public.text_edits_check_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'pending' then
    raise exception 'a text edit starts as pending'
      using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.companies c
    where c.id = new.company_id and c.client_text_edits
  ) then
    raise exception 'the company has not opted in to client text edits'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger text_edits_check_insert
  before insert on public.text_edits
  for each row execute function public.text_edits_check_insert();

-- A pending change can be decided or superseded, once. Nothing else changes,
-- whoever writes (the owner and `service_role` included), and nothing is
-- deleted.
create function public.text_edits_decide_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'text edits cannot be deleted: % is not allowed', tg_op
      using errcode = '42501';
  end if;
  if (new.id, new.organisation_id, new.company_id, new.site_id,
      new.base_version, new.section_id, new.path, new.before_text,
      new.after_text, new.author_id, new.created_at)
     is distinct from
     (old.id, old.organisation_id, old.company_id, old.site_id,
      old.base_version, old.section_id, old.path, old.before_text,
      old.after_text, old.author_id, old.created_at) then
    raise exception 'a text edit cannot be changed, only decided'
      using errcode = '42501';
  end if;
  if old.status <> 'pending' then
    raise exception 'a decided text edit is final'
      using errcode = '42501';
  end if;
  if new.status = 'pending' then
    raise exception 'a pending text edit can only be decided or superseded'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger text_edits_decide_only
  before update or delete on public.text_edits
  for each row execute function public.text_edits_decide_only();

create trigger text_edits_no_truncate
  before truncate on public.text_edits
  for each statement execute function public.text_edits_decide_only();

alter table public.text_edits enable row level security;

-- Explicit privileges (the hosted project has automatic grants off).
revoke all on table public.text_edits from anon, authenticated, service_role;
grant select on table public.text_edits to authenticated;
grant select, insert on table public.text_edits to service_role;
grant update (status, decided_by, decided_at, decision_note)
  on table public.text_edits to service_role;

create policy text_edits_select on public.text_edits
  for select to authenticated
  using (public.can_view_company(organisation_id, company_id));
