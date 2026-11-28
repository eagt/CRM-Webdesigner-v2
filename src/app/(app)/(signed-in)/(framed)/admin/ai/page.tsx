import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PROVIDER_NOTICE } from "@/ai";
import { loadProviderScreen } from "@/crm/admin/admin";
import { resolveAdminContext } from "@/crm/admin/context";
import { ProviderForm } from "@/crm/admin/ProviderForm";
import styles from "@/crm/auth/auth.module.css";

export const metadata: Metadata = {
  title: "AI service | Webdesigner CRM",
  robots: { index: false, follow: false },
};

async function Provider() {
  const ctx = await resolveAdminContext();
  if (!ctx) {
    return (
      <p role="alert" className={styles.error}>
        Only an administrator can change the AI service.
      </p>
    );
  }
  const screen = await loadProviderScreen(ctx).catch(() => null);
  if (!screen) {
    return (
      <p role="alert" className={styles.error}>
        The AI service settings could not be read. Try again.
      </p>
    );
  }
  return <ProviderForm screen={screen} notice={PROVIDER_NOTICE} />;
}

export default function AiPage() {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>AI service</h1>
      <p>
        <Link href="/admin" className={styles.link}>
          Back to people and access
        </Link>
      </p>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Provider />
      </Suspense>
    </main>
  );
}
