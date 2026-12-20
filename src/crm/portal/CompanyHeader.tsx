import Link from "next/link";
import type { Role } from "@/crm/auth/membership";
import { EXPORT } from "@/crm/export/strings";
import styles from "./portal.module.css";
import { PORTAL } from "./strings";

/**
 * The company's name, with the actions that belong to the whole company on the
 * right (X.25). Import Site is the team's and the administrator's; Export Site
 * is the administrator's alone and exports the selected site. A client gets
 * the name only.
 */
export function CompanyHeader({
  company,
  siteId,
  role,
}: {
  company: { id: string; name: string };
  siteId?: string;
  role: Role;
}) {
  const base = `/companies/${encodeURIComponent(company.id)}`;
  return (
    <div className={styles.companyHeader} data-testid="company-header">
      <h1 className={styles.companyName}>{company.name}</h1>
      {role !== "client" ? (
        <div className={styles.actionRow}>
          <Link className={styles.dashedButton} href={`${base}/import`}>
            {PORTAL.importSite}
          </Link>
          {role === "admin" && siteId ? (
            <Link
              className={styles.outlineButton}
              href={`${base}/export?site=${encodeURIComponent(siteId)}`}
            >
              {EXPORT.openLink}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
