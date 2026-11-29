-- P6.3: project-level notes. A note is about the project, not about a place on
-- the site (comments, P6.2, are about a section). Anyone who may see the
-- project may leave one, and everyone who may see the project reads them
-- (the brief: "comment and leave notes: yes" for all three roles).
--
-- Additive: one new table. Append-only like comments and versions: nobody
-- edits or deletes a note (no privilege for anyone, and a trigger refuses it
-- for `service_role` and the table owner too). A mistake is answered with a
-- new note.

create table public.project_notes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  author_id uuid not null references auth.users (id) on delete restrict,
  body text not null,
  created_at timestamptz not null default now(),

  constraint project_notes_body_valid
    check (length(btrim(body)) between 1 and 4000),
  constraint project_notes_project_same_organisation_fkey
    foreign key (project_id, organisation_id)
    references public.projects (id, organisation_id) on delete restrict,
  constraint project_notes_author_member_fkey
    foreign key (organisation_id, author_id)
    references public.memberships (organisation_id, user_id)
    on delete restrict
);

create index project_notes_project_idx
  on public.project_notes (project_id, created_at);
create index project_notes_org_idx on public.project_notes (organisation_id);

create function public.project_notes_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'project_notes is append-only: % is not allowed', tg_op
    using errcode = '42501';
end;
$$;

create trigger project_notes_immutable_row
  before update or delete on public.project_notes
  for each row execute function public.project_notes_immutable();
create trigger project_notes_immutable_truncate
  before truncate on public.project_notes
  for each statement execute function public.project_notes_immutable();

alter table public.project_notes enable row level security;

revoke all on table public.project_notes from anon, authenticated, service_role;
grant select, insert on table public.project_notes
  to authenticated, service_role;

create policy project_notes_select on public.project_notes
  for select to authenticated
  using (public.can_view_project(organisation_id, project_id));

create policy project_notes_insert on public.project_notes
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.can_view_project(organisation_id, project_id)
  );
