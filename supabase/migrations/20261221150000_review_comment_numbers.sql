-- Root comments keep one number for the lifetime of a site, across versions.
alter table public.review_comments add column pin_number integer;

with numbered as (
  select id, row_number() over (partition by site_id order by created_at, id)::integer as n
  from public.review_comments where parent_id is null
)
update public.review_comments c set pin_number = numbered.n
from numbered where c.id = numbered.id;

alter table public.review_comments add constraint review_comments_pin_number_valid
  check ((parent_id is null and pin_number > 0 and pin_number is not null)
      or (parent_id is not null and pin_number is null));
create unique index review_comments_site_pin_number_key
  on public.review_comments (site_id, pin_number) where parent_id is null;

create function public.review_comments_assign_pin_number()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is null then
    -- Serialise allocations per site, including concurrent first comments.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.site_id::text, 0));
    select coalesce(max(c.pin_number), 0) + 1 into new.pin_number
      from public.review_comments c where c.site_id = new.site_id and c.parent_id is null;
  else
    new.pin_number := null;
  end if;
  return new;
end;
$$;
revoke all on function public.review_comments_assign_pin_number() from public;
create trigger review_comments_assign_pin_number
  before insert on public.review_comments
  for each row execute function public.review_comments_assign_pin_number();

create function public.review_comments_keep_pin_number()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.pin_number is distinct from old.pin_number then
    raise exception 'a comment number cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger review_comments_keep_pin_number
  before update on public.review_comments
  for each row execute function public.review_comments_keep_pin_number();
