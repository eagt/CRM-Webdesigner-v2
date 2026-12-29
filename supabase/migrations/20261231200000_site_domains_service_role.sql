-- P11.3 fix: the server writes custom domains with `service_role`, but the
-- table's migration never granted it any right. The local database hands
-- those rights out by default; the hosted one does not, so every list, add,
-- check and remove was refused ("permission denied for table site_domains").
-- Additive: it only gives the rights the code already assumes. Signed-in
-- people keep select only (their policy is unchanged).

grant select, insert, update, delete on table public.site_domains to service_role;
