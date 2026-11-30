import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listPeople } from "@/crm/admin/admin";
import adminStyles from "@/crm/admin/admin.module.css";
import { resolveAdminContext } from "@/crm/admin/context";
import { ROLE_OPTIONS } from "@/crm/admin/roles";
import { TestEmailForm } from "@/crm/admin/TestEmailForm";
import styles from "@/crm/auth/auth.module.css";

export const metadata: Metadata = {
  title: "People and access | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const ROLE_LABEL = Object.fromEntries(
  ROLE_OPTIONS.map((o) => [o.value, o.label]),
) as Record<string, string>;

async function People() {
  const ctx = await resolveAdminContext();
  if (!ctx) {
    return (
      <p role="alert" className={styles.error}>
        Only an administrator can manage people and access.
      </p>
    );
  }
  const people = await listPeople(ctx).catch(() => null);
  if (!people) {
    return (
      <p role="alert" className={styles.error}>
        The people could not be read. Try again.
      </p>
    );
  }
  return (
    <>
      <nav aria-label="Admin" className={adminStyles.actions}>
        <Link href="/invite" className={styles.link}>
          Invite a person
        </Link>
        <Link href="/admin/ai" className={styles.link}>
          AI service
        </Link>
      </nav>
      <table className={adminStyles.table}>
        <caption className={styles.hint}>
          Everyone in your organisation. Administrators have every project.
        </caption>
        <thead>
          <tr>
            <th scope="col">Email</th>
            <th scope="col">Role</th>
            <th scope="col">Access</th>
          </tr>
        </thead>
        <tbody>
          {people.map((person) => {
            const name = person.email ?? "a person without an email";
            return (
              <tr key={person.userId}>
                <th scope="row">{name}</th>
                <td>{ROLE_LABEL[person.role]}</td>
                <td>
                  <Link
                    href={`/admin/people/${person.userId}`}
                    className={styles.link}
                    aria-label={`Manage ${name}`}
                  >
                    Manage
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h2 className={styles.title}>Email</h2>
      <TestEmailForm />
    </>
  );
}

export default function AdminPage() {
  return (
    <main id="main" className={styles.page + " " + styles.wide}>
      <h1 className={styles.title}>People and access</h1>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <People />
      </Suspense>
    </main>
  );
}
