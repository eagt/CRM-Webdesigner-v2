-- Fonts are uploaded only through the server after its site-specific design
-- permission and file checks. Existing image, video and caption rules remain.
update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'font/woff2')
where id = 'media' and not ('font/woff2' = any(allowed_mime_types));

alter policy media_insert on storage.objects with check (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
);
alter policy media_update on storage.objects using (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
) with check (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
);
alter policy media_delete on storage.objects using (
  bucket_id = 'media'
  and lower(name) not like '%.woff2'
  and public.has_org_role(public.media_object_org(name), array['admin', 'team'])
);
