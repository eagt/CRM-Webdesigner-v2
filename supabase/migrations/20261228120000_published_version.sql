-- P11.1: publishing is a pointer, not a version.
--
-- `sites.published_version` is the version of the site that is live, or null
-- when nothing is. Publish sets it, unpublish clears it, and neither writes a
-- spec version: the spec says what the site contains, this says which version
-- of it the public sees. A newer version can be edited while an older one is
-- live, and the version a client approved can be the one that goes live.
--
-- Additive and backward compatible: a nullable column and a foreign key, so the
-- running site keeps working before and after. Nothing is rewritten.
--
-- Who and when: `published_changed_by` and `published_changed_at` record the
-- last time the pointer was set or cleared (the spec history cannot, because no
-- version is written). They are the current state, not a log.
--
-- Access: `authenticated` has SELECT on `sites` and no write privilege at all,
-- so a signed-in person (a client included) can never write these columns, and
-- the read follows the existing `sites_select` policy. Writes are made by the
-- server with `service_role`, after it has checked rights and the pre-publish
-- gate.

alter table public.sites
  add column published_version integer,
  add column published_changed_by uuid references auth.users (id) on delete set null,
  add column published_changed_at timestamptz;

-- The pointer must name a version of the same site. `site_versions` is
-- immutable, so the version cannot change under it. The erasure functions
-- delete a company's versions before its sites, so deleting a version clears
-- the pointer (only that column) instead of blocking the erasure.
alter table public.sites
  add constraint sites_published_version_fkey
  foreign key (id, published_version)
  references public.site_versions (site_id, version)
  on delete set null (published_version);

create index sites_published_changed_by_idx
  on public.sites (published_changed_by)
  where published_changed_by is not null;
