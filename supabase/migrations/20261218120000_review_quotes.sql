-- X.25 Part B: a comment can quote the words the reviewer underlined in the
-- preview ("Check UI", Mark Up).
--
-- Additive: one new nullable column and two new checks. Existing comments keep
-- `quote` null and stay valid. Nothing existing is dropped or renamed, so the
-- running site works before and after this migration.
--
-- What a quote is
--   * The words as the reviewer selected them, whitespace collapsed (the app
--     does that before saving). At most 300 characters.
--   * Only on a root comment that names a section: the words are read from
--     that section. A reply never carries a quote.
--   * Like every other field of a comment, it cannot be changed afterwards.
--     The trigger `review_comments_resolve_only` compares it.
--
-- Who may: the same people as comments (`review_comments_insert`); the
-- policies need no change because they already cover every column of a row
-- the person writes as themselves.

alter table public.review_comments add column quote text;

alter table public.review_comments
  add constraint review_comments_quote_valid check (
    quote is null
    or (length(quote) between 1 and 300 and quote !~ '[[:cntrl:]]')
  );

-- Words are about a section, so a quote needs one.
alter table public.review_comments
  add constraint review_comments_quote_needs_section
    check (quote is null or section_id is not null);

-- A reply carries only its words, never a quote.
alter table public.review_comments
  add constraint review_comments_reply_has_no_quote
    check (parent_id is null or quote is null);

-- The same trigger as before, now comparing `quote` too. Same name, same
-- behaviour for every other column.
create or replace function public.review_comments_resolve_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'review_comments cannot be deleted: % is not allowed', tg_op
      using errcode = '42501';
  end if;
  if (new.id, new.organisation_id, new.project_id, new.site_id, new.version,
      new.parent_id, new.section_id, new.page_slug, new.point_x, new.point_y,
      new.author_id, new.body, new.created_at, new.quote)
     is distinct from
     (old.id, old.organisation_id, old.project_id, old.site_id, old.version,
      old.parent_id, old.section_id, old.page_slug, old.point_x, old.point_y,
      old.author_id, old.body, old.created_at, old.quote) then
    raise exception 'a comment cannot be changed, only resolved or reopened'
      using errcode = '42501';
  end if;
  if old.parent_id is not null
     and (new.resolved_at is not null or new.resolved_by is not null) then
    raise exception 'only a root comment can be resolved'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
