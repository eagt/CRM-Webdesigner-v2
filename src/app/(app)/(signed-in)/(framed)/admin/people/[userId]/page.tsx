import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccessForm } from "@/crm/admin/AccessForm";
import { AdminError, loadPersonAccess } from "@/crm/admin/admin";
import { resolveAdminContext } from "@/crm/admin/context";
import { RoleForm } from "@/crm/admin/RoleForm";
import styles from "@/crm/auth/auth.module.css";

export const metadata: Metadata = {
  title: "Manage a person | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ userId: "off" }];
}

async function Person({
  params,
}: {
  params: PageProps<"/admin/people/[userId]">["params"];
}) {
  const { userId } = await params;
  const ctx = await resolveAdminContext();
  if (!ctx) {
    return (
      <p role="alert" className={styles.error}>
        Only an administrator can manage people and access.
      </p>
    );
  }
  const loaded = await loadPersonAccess(ctx, userId).catch((error) => {
    if (error instanceof AdminError && error.code === "not_found") return null;
    throw error;
  });
  if (!loaded) notFound();
  const { person, companies } = loaded;
  return (
    <>
      <h1 className={styles.title}>
        {person.email ?? "A person without an email"}
      </h1>
      <p>
        <Link href="/admin" className={styles.link}>
          Back to everyone
        </Link>
      </p>
      <h2>Role</h2>
      <RoleForm userId={person.userId} role={person.role} />
      <h2>Companies</h2>
      {person.role === "admin" ? (
        <p>
          An administrator has every company and every right. Nothing to set.
        </p>
      ) : companies.length === 0 ? (
        <p>Your organisation has no companies yet.</p>
      ) : (
        companies.map((company) => (
          <AccessForm
            key={company.companyId}
            userId={person.userId}
            role={person.role as "team" | "client"}
            company={company}
          />
        ))
      )}
    </>
  );
}

export default function PersonPage({
  params,
}: PageProps<"/admin/people/[userId]">) {
  return (
    <main id="main" className={styles.page + " " + styles.wide}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Person params={params} />
      </Suspense>
    </main>
  );
}
