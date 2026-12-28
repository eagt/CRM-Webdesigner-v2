import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PageFrame, PageTitle, SectionTitle } from "@/crm/PageFrame";
import { companyHref } from "@/crm/portal/links";
import { resolveViewer } from "@/crm/portal/viewer";
import {
  setClientTextEditsAction,
  submitTextEditAction,
} from "@/crm/text-edits/actions";
import { ClientEditsSwitch } from "@/crm/text-edits/ClientEditsSwitch";
import { TEXT_EDITS } from "@/crm/text-edits/strings";
import { TextEditsHistory } from "@/crm/text-edits/TextEditsHistory";
import { TextEditsPanel } from "@/crm/text-edits/TextEditsPanel";
import { loadTextEditsView } from "@/crm/text-edits/view";

/**
 * Text edits of a company (P11.5): `/companies/<id>/text`. A client of a
 * company that has opted in changes the words of the site here; each change
 * waits as a pending change. The administrator switches the setting, and the
 * administrator and the team read what was sent. A company the person may not
 * see answers like one that does not exist.
 */
export const metadata: Metadata = {
  title: "Text Edits | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ companyId: "off" }];
}

async function Body({
  params,
}: Pick<PageProps<"/companies/[companyId]/text">, "params">) {
  const { companyId } = await params;
  const viewer = await resolveViewer();
  const view = viewer ? await loadTextEditsView(viewer, { companyId }) : null;
  if (!viewer || !view?.ok) {
    return (
      <>
        <PageTitle>{TEXT_EDITS.title}</PageTitle>
        <Alert variant="destructive">
          {view && !view.ok && view.code === "failed"
            ? TEXT_EDITS.failure.failed
            : TEXT_EDITS.notFound}
        </Alert>
      </>
    );
  }
  const client = viewer.role === "client";
  return (
    <>
      <PageTitle>{TEXT_EDITS.title}</PageTitle>
      <p className="m-0 text-muted-foreground">
        {client ? TEXT_EDITS.intro : TEXT_EDITS.teamIntro}
      </p>
      <Button
        variant="outline"
        size="lg"
        className="self-start"
        render={<Link href={companyHref(companyId)} />}
      >
        {TEXT_EDITS.back}
      </Button>
      {viewer.role === "admin" ? (
        <ClientEditsSwitch
          companyId={companyId}
          enabled={view.enabled}
          set={setClientTextEditsAction}
        />
      ) : null}
      {client && !view.enabled ? (
        <Alert role="note">{TEXT_EDITS.off}</Alert>
      ) : null}
      {!view.site ? (
        <p className="m-0 text-muted-foreground">{TEXT_EDITS.noSite}</p>
      ) : (
        <>
          {client && view.enabled ? (
            <TextEditsPanel
              companyId={companyId}
              siteId={view.site.id}
              texts={view.texts}
              actions={{ submit: submitTextEditAction }}
            />
          ) : null}
          {!client || view.enabled ? (
            <section className="flex flex-col gap-3">
              <SectionTitle>{TEXT_EDITS.historyHeading}</SectionTitle>
              <TextEditsHistory edits={view.edits} />
            </section>
          ) : null}
        </>
      )}
    </>
  );
}

export default function TextEditsPage({
  params,
}: PageProps<"/companies/[companyId]/text">) {
  return (
    <PageFrame width="wide">
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} />
      </Suspense>
    </PageFrame>
  );
}
