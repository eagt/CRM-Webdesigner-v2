import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/crm/auth/auth.module.css";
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
  return (
    <>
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
      <Link href="/auth/set-password" className={styles.link}>
        Change your password
      </Link>
    </>
  );
}

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>Your account</h1>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Details searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
