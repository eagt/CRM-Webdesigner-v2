-- X.3i: a file's name must say what it is.
--
-- The app only ever makes names that end in the extension of the checked type
-- (`buildMediaPath`: jpg, png, webp, avif, gif, mp4, webm, vtt). The bucket
-- checks the declared type, but nothing tied the name to it, so a signed-in
-- team member writing straight to storage could store a page as
-- `page.html` under the type image/png. New and renamed names must now end in
-- one of those extensions. Fonts (`.woff2`) stay refused here: only the server
-- writes them.
--
-- Additive and backward compatible: only inserts and the new name of an update
-- are checked. Files already stored keep working, and deletes are unchanged.
--
-- Check after applying (read-only, expect one row, `true` in both columns):
--   select
--     pg_get_expr(polwithcheck, polrelid) like '%(jpg|png|webp|avif|gif|mp4|webm|vtt)%' as insert_checks_name
--   from pg_policy where polname = 'media_insert';

alter policy media_insert on storage.objects with check (
  bucket_id = 'media'
  and lower(name) !~ '\.woff2$'
  and lower(name) ~ '\.(jpg|png|webp|avif|gif|mp4|webm|vtt)$'
  and public.can_write_media(name)
);

alter policy media_update on storage.objects with check (
  bucket_id = 'media'
  and lower(name) !~ '\.woff2$'
  and lower(name) ~ '\.(jpg|png|webp|avif|gif|mp4|webm|vtt)$'
  and public.can_write_media(name)
);
