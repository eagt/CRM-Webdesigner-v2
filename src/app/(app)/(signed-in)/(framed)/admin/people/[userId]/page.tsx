import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import { AdminError, loadPersonAccess } from "@/crm/admin/admin";
import { resolveAdminContext } from "@/crm/admin/context";
import { PersonDetails } from "@/crm/admin/PersonDetails";
import { adminStrings } from "@/crm/admin/strings";
import { PageFrame } from "@/crm/PageFrame";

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
    return <Alert variant="destructive">{adminStrings.people.notAdmin}</Alert>;
  }
  const loaded = await loadPersonAccess(ctx, userId).catch((error) => {
    if (error instanceof AdminError && error.code === "not_found") return null;
    throw error;
  });
  if (!loaded) notFound();
  return <PersonDetails person={loaded.person} companies={loaded.companies} />;
}

export default function PersonPage({
  params,
}: PageProps<"/admin/people/[userId]">) {
  return (
    <PageFrame width="wide">
      <Suspense fallback={<p role="status">{adminStrings.loading}</p>}>
        <Person params={params} />
      </Suspense>
    </PageFrame>
  );
}
