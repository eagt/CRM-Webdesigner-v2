import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import authStyles from "@/crm/auth/auth.module.css";
import portalStyles from "@/crm/portal/portal.module.css";
import { CompanyScreen } from "@/crm/portal/CompanyScreen";
import { loadCompanyView } from "@/crm/portal/companies";
import { PORTAL } from "@/crm/portal/strings";
import {
  addCommentAction,
  decideReviewAction,
  requestReviewAction,
  addNoteAction,
  replyToCommentAction,
  setCommentResolvedAction,
} from "@/crm/review/actions";
import { listCommentThreads } from "@/crm/review/comments";
import { listFeed } from "@/crm/review/feed";
import { listNotes } from "@/crm/review/notes";
import { getReviewStatus } from "@/crm/review/review-state";
import { textEditsOpen } from "@/crm/text-edits/view";
import { resolveViewer } from "@/crm/portal/viewer";
import { readSectionCss } from "@/renderer/section-css";

/**
 * One company, for a person who may look at it (P6.1): `/companies/<id>`, with
 * `?page=<slug>`, `?version=<n>` and `?site=<id>` to choose what is shown.
 * A company the person may not see answers exactly like one that
 * does not exist. Kept out of search engines.
 */
export const metadata: Metadata = {
  title: "Company | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ companyId: "off" }];
}

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

function wholeNumber(value: string | undefined): number | undefined {
  if (value === undefined || !/^[1-9][0-9]{0,8}$/.test(value)) return undefined;
  return Number(value);
}

async function Body({
  params,
  searchParams,
}: Pick<PageProps<"/companies/[companyId]">, "params" | "searchParams">) {
  const { companyId } = await params;
  const query = await searchParams;
  const viewer = await resolveViewer();
  if (!viewer) {
    return (
      <>
        <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
        <Alert variant="destructive">{PORTAL.notFound}</Alert>
      </>
    );
  }
  const outcome = await loadCompanyView(viewer, {
    companyId,
    siteId: first(query.site),
    version: wholeNumber(first(query.version)),
  });
  const threads =
    outcome.ok && outcome.site
      ? await listCommentThreads(viewer, {
          companyId,
          siteId: outcome.site.id,
        })
      : null;
  const reviewStatus =
    outcome.ok && outcome.site
      ? await getReviewStatus(viewer, {
          companyId,
          siteId: outcome.site.id,
          latestVersion: outcome.site.latestVersion,
        })
      : null;
  const notes = outcome.ok ? await listNotes(viewer, { companyId }) : null;
  const feed = outcome.ok ? await listFeed(viewer, { companyId }) : null;
  const textEdits = outcome.ok ? await textEditsOpen(viewer, companyId) : false;
  return (
    <>
      {outcome.ok ? null : (
        <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
      )}
      <CompanyScreen
        role={viewer.role}
        textEdits={textEdits}
        reviewState={
          reviewStatus?.ok
            ? {
                status: reviewStatus.status,
                canRequest: viewer.role !== "client",
                viewerId: viewer.userId,
                actions: {
                  request: requestReviewAction,
                  decide: decideReviewAction,
                },
              }
            : undefined
        }
        feed={
          feed?.ok ? { items: feed.items, viewerId: viewer.userId } : undefined
        }
        notes={
          notes?.ok
            ? {
                notes: notes.notes,
                viewerId: viewer.userId,
                add: addNoteAction,
              }
            : undefined
        }
        review={
          threads?.ok
            ? {
                threads: threads.threads,
                viewerId: viewer.userId,
                actions: {
                  add: addCommentAction,
                  reply: replyToCommentAction,
                  resolve: setCommentResolvedAction,
                },
              }
            : undefined
        }
        outcome={outcome}
        page={first(query.page) ?? ""}
        sectionCss={readSectionCss()}
        questionnaireHref={`/companies/${encodeURIComponent(companyId)}/questionnaire`}
      />
    </>
  );
}

export default function CompanyPage({
  params,
  searchParams,
}: PageProps<"/companies/[companyId]">) {
  return (
    <main
      id="main"
      className={`${authStyles.page} ${portalStyles.companyPage}`}
    >
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
