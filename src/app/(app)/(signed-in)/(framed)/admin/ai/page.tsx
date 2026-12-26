import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PROVIDER_NOTICE } from "@/ai";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { loadProviderScreen } from "@/crm/admin/admin";
import { resolveAdminContext } from "@/crm/admin/context";
import { ProviderForm } from "@/crm/admin/ProviderForm";
import { adminStrings } from "@/crm/admin/strings";
import { PageFrame, PageTitle } from "@/crm/PageFrame";

export const metadata: Metadata = {
  title: "AI service | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const t = adminStrings.ai;

async function Provider() {
  const ctx = await resolveAdminContext();
  if (!ctx) {
    return <Alert variant="destructive">{t.notAdmin}</Alert>;
  }
  const screen = await loadProviderScreen(ctx).catch(() => null);
  if (!screen) {
    return <Alert variant="destructive">{t.readFailed}</Alert>;
  }
  return <ProviderForm screen={screen} notice={PROVIDER_NOTICE} />;
}

export default function AiPage() {
  return (
    <PageFrame>
      <PageTitle>{t.title}</PageTitle>
      <div>
        <Button
          variant="link"
          className="h-auto min-h-6 px-0 underline"
          render={<Link href="/admin" />}
        >
          {t.back}
        </Button>
      </div>
      <Suspense fallback={<p role="status">{adminStrings.loading}</p>}>
        <Provider />
      </Suspense>
    </PageFrame>
  );
}
