import Link from "next/link";
import type { Role } from "@/crm/auth/membership";
import authStyles from "@/crm/auth/auth.module.css";
import { EXPORT } from "@/crm/export/strings";
import styles from "./portal.module.css";
import { PORTAL } from "./strings";

/** Actions belong to the company being viewed. Exports use its selected site. */
export function CompanyActions({
  projectId,
  siteId,
  role,
}: {
  projectId: string;
  siteId?: string;
  role: Role;
}) {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  return (
    <nav aria-label="Company site actions" className={styles.toolLinks}>
      {role !== "client" ? (
        <>
          <Link className={authStyles.link} href={`${base}/new-site`}>
            {PORTAL.newSite}
          </Link>
          <Link className={authStyles.link} href={`${base}/import`}>
            {PORTAL.importSite}
          </Link>
        </>
      ) : null}
      {role !== "team" && siteId ? (
        <Link
          className={authStyles.link}
          href={`${base}/export?site=${encodeURIComponent(siteId)}`}
        >
          {EXPORT.openLink}
        </Link>
      ) : null}
    </nav>
  );
}
