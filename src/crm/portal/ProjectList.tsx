import Link from "next/link";
import authStyles from "../auth/auth.module.css";
import styles from "./portal.module.css";
import { projectHref } from "./links";
import type { ProjectListOutcome } from "./projects";
import { PORTAL } from "./strings";

/**
 * The projects a person may look at (P6.1), with a link to start a new site
 * for anyone who may (`canCreate`: the team, never a client).
 */
export function ProjectList({
  outcome,
  canCreate = false,
}: {
  outcome: ProjectListOutcome;
  canCreate?: boolean;
}) {
  const newSite = canCreate ? (
    <p>
      <Link href="/questionnaire" className={authStyles.link}>
        {PORTAL.newSite}
      </Link>
    </p>
  ) : null;
  if (!outcome.ok) {
    return (
      <p role="alert" className={authStyles.error}>
        {PORTAL.listFailed}
      </p>
    );
  }
  if (outcome.projects.length === 0) {
    return (
      <>
        <p className={authStyles.intro}>{PORTAL.listEmpty}</p>
        {newSite}
      </>
    );
  }
  return (
    <>
      {newSite}
      <ul className={styles.projectList}>
        {outcome.projects.map((project) => (
          <li key={project.id} className={styles.projectItem}>
            <Link
              href={projectHref(project.id)}
              className={authStyles.link}
              aria-label={PORTAL.open(project.name)}
            >
              {project.name}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
