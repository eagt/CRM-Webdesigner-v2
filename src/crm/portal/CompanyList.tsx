import Link from "next/link";
import authStyles from "../auth/auth.module.css";
import styles from "./portal.module.css";
import { companyHref } from "./links";
import type { CompanyListOutcome } from "./companies";
import { PORTAL } from "./strings";

/**
 * The companies a person may look at (P6.1), with links to start a new site
 * from the questionnaire or import one from its address (P7.10) for anyone
 * who may (`canCreate`: the team, never a client).
 */
export function CompanyList({
  outcome,
}: {
  outcome: CompanyListOutcome;
  canCreate?: boolean;
}) {
  if (!outcome.ok) {
    return (
      <p role="alert" className={authStyles.error}>
        {PORTAL.listFailed}
      </p>
    );
  }
  if (outcome.companies.length === 0) {
    return (
      <>
        <p className={authStyles.intro}>{PORTAL.listEmpty}</p>
      </>
    );
  }
  return (
    <>
      <ul className={styles.companyList}>
        {outcome.companies.map((company) => (
          <li key={company.id} className={styles.companyItem}>
            <Link
              href={companyHref(company.id)}
              className={authStyles.link}
              aria-label={PORTAL.open(company.name)}
            >
              {company.name}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
