import Link from "next/link";
import type { Role } from "@/crm/auth/membership";
import { projectHref } from "./links";
import styles from "./portal.module.css";
import { PORTAL } from "./strings";

/**
 * The company's sites as tabs (X.25), shown with one site too. They are links
 * (each is its own address), so the selected one is `aria-current`. New Site
 * ends the row for the team and the administrator.
 */
export function SiteTabs({
  projectId,
  sites,
  selectedId,
  role,
}: {
  projectId: string;
  sites: readonly { id: string }[];
  selectedId?: string;
  role: Role;
}) {
  const canCreate = role !== "client";
  if (sites.length === 0 && !canCreate) return null;
  return (
    <nav aria-label={PORTAL.siteChoice}>
      <ul className={styles.tabs}>
        {sites.map((site, index) => (
          <li key={site.id}>
            <Link
              href={projectHref(projectId, { site: site.id })}
              className={styles.tab}
              aria-current={site.id === selectedId ? "page" : undefined}
            >
              {PORTAL.siteLabel(index + 1)}
            </Link>
          </li>
        ))}
        {canCreate ? (
          <li className={styles.newSiteItem}>
            <Link
              href={`/projects/${encodeURIComponent(projectId)}/new-site`}
              className={styles.dashedButton}
            >
              <span>
                <span aria-hidden="true">+ </span>
                {PORTAL.newSite}
              </span>
            </Link>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
