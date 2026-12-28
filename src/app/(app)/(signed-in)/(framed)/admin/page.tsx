import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { listPeople } from "@/crm/admin/admin";
import { resolveAdminContext } from "@/crm/admin/context";
import { PeopleTable } from "@/crm/admin/PeopleTable";
import { adminStrings } from "@/crm/admin/strings";
import { TestEmailForm } from "@/crm/admin/TestEmailForm";
import { TestErrorForm } from "@/crm/admin/TestErrorForm";
import { PageFrame, PageTitle, SectionTitle } from "@/crm/PageFrame";

export const metadata: Metadata = {
  title: "People and access | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const t = adminStrings.people;

async function People() {
  const ctx = await resolveAdminContext();
  if (!ctx) {
    return <Alert variant="destructive">{t.notAdmin}</Alert>;
  }
  const people = await listPeople(ctx).catch(() => null);
  if (!people) {
    return <Alert variant="destructive">{t.readFailed}</Alert>;
  }
  return (
    <>
      <nav aria-label={t.navLabel} className="flex flex-wrap gap-2">
        <Button variant="outline" render={<Link href="/invite" />}>
          {t.invite}
        </Button>
        <Button variant="outline" render={<Link href="/admin/ai" />}>
          {t.aiService}
        </Button>
      </nav>
      <PeopleTable people={people} />
      <div className="flex flex-col gap-3">
        <SectionTitle>{t.emailHeading}</SectionTitle>
        <TestEmailForm />
      </div>
      <div className="flex flex-col gap-3">
        <SectionTitle>{adminStrings.testError.heading}</SectionTitle>
        <TestErrorForm />
      </div>
    </>
  );
}

export default function AdminPage() {
  return (
    <PageFrame width="wide">
      <PageTitle>{t.title}</PageTitle>
      <Suspense fallback={<p role="status">{adminStrings.loading}</p>}>
        <People />
      </Suspense>
    </PageFrame>
  );
}
