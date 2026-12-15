import type { Metadata } from "next";
import { Suspense } from "react";
import authStyles from "@/crm/auth/auth.module.css";
import { ProjectList } from "@/crm/portal/ProjectList";
import { listViewableProjects } from "@/crm/portal/projects";
import { PORTAL } from "@/crm/portal/strings";
import { resolveViewer } from "@/crm/portal/viewer";

/** The projects a person may look at (P6.1): `/projects`. */
export const metadata: Metadata = {
  title: "Companies | Webdesigner CRM",
  robots: { index: false, follow: false },
};

async function Projects() {
  const viewer = await resolveViewer();
  if (!viewer) {
    return (
      <p role="alert" className={authStyles.error}>
        {PORTAL.listEmpty}
      </p>
    );
  }
  return (
    <ProjectList
      outcome={await listViewableProjects(viewer)}
      // Writing a site is the team's, never a client's (P5.10).
      canCreate={viewer.role !== "client"}
    />
  );
}

export default function ProjectsPage() {
  return (
    <main id="main" className={`${authStyles.page} ${authStyles.wide}`}>
      <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
      <p className={authStyles.intro}>{PORTAL.listIntro}</p>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Projects />
      </Suspense>
    </main>
  );
}
