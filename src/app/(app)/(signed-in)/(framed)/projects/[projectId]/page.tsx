import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import authStyles from "@/crm/auth/auth.module.css";
import { ProjectScreen } from "@/crm/portal/ProjectScreen";
import { loadProjectView } from "@/crm/portal/projects";
import { EXPORT } from "@/crm/export/strings";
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
import { resolveViewer } from "@/crm/portal/viewer";
import { readSectionCss } from "@/renderer/section-css";

/**
 * One project, for a person who may look at it (P6.1): `/projects/<id>`, with
 * `?page=<slug>`, `?version=<n>` and `?site=<id>` to choose what is shown.
 * Read only. A project the person may not see answers exactly like one that
 * does not exist. Kept out of search engines.
 */
export const metadata: Metadata = {
  title: "Project | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ projectId: "off" }];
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
}: Pick<PageProps<"/projects/[projectId]">, "params" | "searchParams">) {
  const { projectId } = await params;
  const query = await searchParams;
  const viewer = await resolveViewer();
  if (!viewer) {
    return (
      <>
        <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
        <p role="alert" className={authStyles.error}>
          {PORTAL.notFound}
        </p>
      </>
    );
  }
  const outcome = await loadProjectView(viewer, {
    projectId,
    siteId: first(query.site),
    version: wholeNumber(first(query.version)),
  });
  const threads =
    outcome.ok && outcome.site
      ? await listCommentThreads(viewer, {
          projectId,
          siteId: outcome.site.id,
        })
      : null;
  const reviewStatus =
    outcome.ok && outcome.site
      ? await getReviewStatus(viewer, {
          projectId,
          siteId: outcome.site.id,
          latestVersion: outcome.site.latestVersion,
        })
      : null;
  const notes = outcome.ok ? await listNotes(viewer, { projectId }) : null;
  const feed = outcome.ok ? await listFeed(viewer, { projectId }) : null;
  return (
    <>
      <h1 className={authStyles.title}>
        {outcome.ok ? outcome.project.name : PORTAL.listTitle}
      </h1>
      {outcome.ok && viewer.role !== "team" ? (
        <p>
          <Link
            className={authStyles.link}
            href={`/projects/${encodeURIComponent(projectId)}/export`}
          >
            {EXPORT.openLink}
          </Link>
        </p>
      ) : null}
      <ProjectScreen
        // The team's links to the site's editor and answers; never a client's.
        teamTools={viewer.role !== "client"}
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
        questionnaireHref={`/projects/${encodeURIComponent(projectId)}/questionnaire`}
      />
    </>
  );
}

export default function ProjectPage({
  params,
  searchParams,
}: PageProps<"/projects/[projectId]">) {
  return (
    <main id="main" className={`${authStyles.page} ${authStyles.wide}`}>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
