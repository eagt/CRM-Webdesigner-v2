import Link from "next/link";
import type { Role } from "@/crm/auth/membership";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { companyHref } from "./links";
import { PORTAL } from "./strings";

/**
 * The company's sites as tabs (X.25), shown with one site too. They are links
 * (each is its own address), so they stay a navigation, not the Tabs
 * component, which is for panels on one page; the selected one is
 * `aria-current`. New Site ends the row for the team and the administrator.
 */
export function SiteTabs({
  companyId,
  sites,
  selectedId,
  role,
}: {
  companyId: string;
  sites: readonly { id: string }[];
  selectedId?: string;
  role: Role;
}) {
  const canCreate = role !== "client";
  if (sites.length === 0 && !canCreate) return null;
  return (
    <nav aria-label={PORTAL.siteChoice}>
      <ul className="m-0 mb-4 flex list-none items-center gap-1 overflow-x-auto border-b border-border p-1">
        {sites.map((site, index) => {
          const current = site.id === selectedId;
          return (
            <li key={site.id} className="flex-none">
              <Button
                variant="ghost"
                className={cn(
                  "h-9 rounded-none border-b-2 border-b-transparent px-3 text-muted-foreground",
                  current && "border-b-primary font-bold text-foreground",
                )}
                render={
                  <Link
                    href={companyHref(companyId, { site: site.id })}
                    aria-current={current ? "page" : undefined}
                  />
                }
              >
                {PORTAL.siteLabel(index + 1)}
              </Button>
            </li>
          );
        })}
        {canCreate ? (
          <li className="ms-2 flex-none">
            <Button
              variant="outline"
              className="border-dashed"
              render={
                <Link
                  href={`/companies/${encodeURIComponent(companyId)}/new-site`}
                />
              }
            >
              <span>
                <span aria-hidden="true">+ </span>
                {PORTAL.newSite}
              </span>
            </Button>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
