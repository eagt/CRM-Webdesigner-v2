import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/crm/auth/auth.module.css";
import { listAssignedProjects } from "@/crm/access";
import { listProjects, listSites } from "@/crm/archive";
import { findMembership } from "@/crm/auth/membership";
import { createServiceClient } from "@/crm/auth/service-client";
import { getSignedInUser } from "@/crm/auth/session";

export const metadata: Metadata = {
  title: "Account | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const ROLE_LABEL = {
  admin: "Administrator",
  team: "Team member",
  client: "Client",
} as const;

async function Details({
  searchParams,
}: Pick<PageProps<"/account">, "searchParams">) {
  const { password } = await searchParams;
  const user = await getSignedInUser();
  const db = createServiceClient();
  const membership =
    user && db ? await findMembership(db, user.id).catch(() => null) : null;
  // A client opens their questionnaire from here (P5.9).
  let projects: {
    id: string;
    name: string;
    sites: { id: string; label: string }[];
  }[] = [];
  if (user && db && membership?.role === "client") {
    const assigned: string[] = await listAssignedProjects(db, {
      organisationId: membership.organisationId,
      userId: user.id,
    }).catch(() => []);
    const live = await listProjects(db, {
      organisationId: membership.organisationId,
    }).catch(() => []);
    projects = await Promise.all(
      live
        .filter((p) => assigned.includes(p.id))
        .map(async (p) => ({
          id: p.id,
          name: p.name,
          // Sites have no name; the client sees them as Site 1, Site 2, oldest first.
          sites: (
            await listSites(db, {
              organisationId: membership.organisationId,
              projectId: p.id,
            }).catch(() => [])
          ).map((s, i) => ({ id: s.id, label: `Site ${i + 1}` })),
        })),
    );
  }
  // A client sees their company's name as the heading (P5.9).
  const title = projects.length === 1 ? projects[0].name : "Your account";
  return (
    <>
      <h1 className={styles.title}>{title}</h1>
      {password === "saved" ? (
        <p role="status" className={styles.success}>
          Your password is saved.
        </p>
      ) : null}
      <dl className={styles.list}>
        <dt>Email</dt>
        <dd>{user?.email ?? "none"}</dd>
        <dt>Role</dt>
        <dd>
          {membership
            ? ROLE_LABEL[membership.role]
            : "No organisation yet. Ask an administrator to invite you."}
        </dd>
      </dl>
      {projects.length > 0 ? (
        <section aria-labelledby="your-projects">
          <h2 id="your-projects">Your projects</h2>
          <ul>
            {projects.map((project) => (
              <li key={project.id}>
                {projects.length > 1 ? `${project.name}: ` : null}
                {project.sites.map((site) => (
                  <span key={site.id}>
                    <Link
                      href={`/projects/${project.id}?site=${site.id}`}
                      className={styles.link}
                    >
                      {site.label}
                    </Link>
                    {", "}
                  </span>
                ))}
                <Link
                  href={`/projects/${project.id}/questionnaire`}
                  className={styles.link}
                >
                  Open the questionnaire
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Link href="/auth/set-password" className={styles.link}>
        Change your password
      </Link>
    </>
  );
}

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <main id="main" className={styles.page}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Details searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
