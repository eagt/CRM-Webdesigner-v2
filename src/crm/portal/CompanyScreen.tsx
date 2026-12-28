import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { companyHref } from "./links";
import type { CompanyViewOutcome } from "./companies";
import { readSourceUrl } from "@/spec";
import { siteIsWritten } from "../generation/outcome";
import { SiteReview } from "../review/SiteReview";
import type { ReviewActions } from "../review/CommentsPanel";
import type { CommentThread } from "../review/comments";
import {
  ReviewStatusPanel,
  type ReviewStateActions,
} from "../review/ReviewStatusPanel";
import type { ReviewStatus } from "../review/review-state";
import { NotesPanel } from "../review/NotesPanel";
import type { AddNoteOutcome, CompanyNote } from "../review/notes";
import { FeedPanel } from "../review/FeedPanel";
import type { FeedItem } from "../review/feed";
import type { Role } from "@/crm/auth/membership";
import { CompanyHeader } from "./CompanyHeader";
import { SitePreview } from "./SitePreview";
import { SiteTabs } from "./SiteTabs";
import { PORTAL } from "./strings";

export interface CompanyScreenProps {
  outcome: CompanyViewOutcome;
  /** The page asked for in the address (`""`: the home page). */
  page: string;
  sectionCss: readonly string[];
  /** Whether the viewer can open the questionnaire (a company with no site yet). */
  questionnaireHref?: string;
  /** Show the link to the text-edit screen (P11.5). */
  textEdits?: boolean;
  /**
   * Who is looking. The team and the administrator get the company's and the
   * site's buttons (P3.15, X.25); a client, the default, gets none of them.
   */
  role?: Role;
  /** With this, the preview takes comments (P6.2); without, it only shows. */
  review?: {
    threads: CommentThread[];
    viewerId: string;
    actions: ReviewActions;
  };
  /** Where the review of the latest version stands (P6.4). */
  reviewState?: {
    status: ReviewStatus;
    canRequest: boolean;
    viewerId: string;
    actions: ReviewStateActions;
  };
  /** The company's notes (P6.3). Shown with or without a site. */
  notes?: {
    notes: CompanyNote[];
    viewerId: string;
    add: (request: unknown) => Promise<AddNoteOutcome>;
  };
  /** What happened on the company (P6.6). Shown with or without a site. */
  feed?: { items: FeedItem[]; viewerId: string };
  /** More screens for the company (review states, the feed) go here. */
  children?: React.ReactNode;
}

/** A text link: the shadcn link style, underlined so it shows without colour. */
const LINK = buttonVariants({
  variant: "link",
  className: "h-auto min-h-9 justify-start px-0 underline",
});

/** The heading of a block on the company page. */
const HEADING = "mt-5 mb-2 text-lg font-semibold";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : `${dateFormat.format(date)} UTC`;
}

/** One company: its sites, the selected site's preview and its version history (P6.1, X.25). */
export function CompanyScreen({
  outcome,
  page,
  sectionCss,
  questionnaireHref,
  textEdits = false,
  role = "client",
  review,
  reviewState,
  notes,
  feed,
  children,
}: CompanyScreenProps) {
  if (!outcome.ok) {
    return (
      <Alert variant="destructive">
        {outcome.code === "not_found" ? PORTAL.notFound : PORTAL.failed}
      </Alert>
    );
  }
  const { company, site, sites } = outcome;
  const notesBlock = notes ? (
    <NotesPanel
      companyId={company.id}
      notes={notes.notes}
      viewerId={notes.viewerId}
      add={notes.add}
    />
  ) : null;
  const feedBlock = feed ? (
    <FeedPanel items={feed.items} viewerId={feed.viewerId} />
  ) : null;
  if (!site) {
    return (
      <>
        <CompanyHeader company={company} role={role} textEdits={textEdits} />
        <SiteTabs companyId={company.id} sites={sites} role={role} />
        <p className="text-muted-foreground">{PORTAL.noSite}</p>
        {questionnaireHref ? (
          <Link href={questionnaireHref} className={LINK}>
            {PORTAL.noSiteQuestionnaire}
          </Link>
        ) : null}
        {notesBlock}
        {feedBlock}
        {children}
      </>
    );
  }
  const choice = (extra: { version?: number; page?: string }) => ({
    site: sites.length > 1 ? site.id : undefined,
    version:
      extra.version ??
      (site.shownVersion === site.latestVersion
        ? undefined
        : site.shownVersion),
    page: extra.page,
  });
  const pages = site.spec.pages.map((p) => ({
    slug: p.slug,
    title: p.title,
    href: companyHref(company.id, choice({ page: p.slug || undefined })),
  }));
  const isOld = site.shownVersion !== site.latestVersion;
  const siteNumber = sites.findIndex((s) => s.id === site.id) + 1;
  return (
    <>
      <CompanyHeader
        company={company}
        siteId={site.id}
        role={role}
        textEdits={textEdits}
      />
      <SiteTabs
        companyId={company.id}
        sites={sites}
        selectedId={site.id}
        role={role}
      />
      {role !== "client" ? (
        <section aria-label={PORTAL.tools.title} className="mb-4 grid gap-3">
          <h2 className="m-0 text-lg font-semibold">
            {siteIsWritten(site.spec)
              ? PORTAL.tools.written(siteNumber)
              : PORTAL.tools.noText(siteNumber)}
          </h2>
          <div className="flex flex-wrap gap-2">
            {siteIsWritten(site.spec) ? null : (
              <Button render={<Link href={`/sites/${site.id}/continue`} />}>
                {PORTAL.tools.writeSite}
              </Button>
            )}
            <Button render={<Link href={`/sites/${site.id}/editor`} />}>
              {PORTAL.tools.openEditor}
            </Button>
            <Button
              variant="outline"
              className="border-dashed"
              render={<Link href={`/sites/${site.id}/answers`} />}
            >
              {PORTAL.tools.editAnswers}
            </Button>
            {readSourceUrl(site.spec.source) ? (
              <Button
                variant="outline"
                className="border-dashed"
                render={<Link href={`/sites/${site.id}/import-again`} />}
              >
                {PORTAL.tools.importAgain}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
      {outcome.versionMissing ? (
        <Alert role="status" className="mb-3">
          {PORTAL.versionMissing}
        </Alert>
      ) : null}
      {isOld ? (
        <Alert role="status" className="mb-3">
          {PORTAL.viewingOld(site.shownVersion, site.latestVersion)}{" "}
          <Link
            href={companyHref(company.id, {
              site: sites.length > 1 ? site.id : undefined,
              page: page || undefined,
            })}
            className={LINK}
          >
            {PORTAL.backToLatest}
          </Link>
        </Alert>
      ) : null}
      {reviewState ? (
        <ReviewStatusPanel
          companyId={company.id}
          siteId={site.id}
          status={reviewState.status}
          shownVersion={site.shownVersion}
          canRequest={reviewState.canRequest}
          viewerId={reviewState.viewerId}
          actions={reviewState.actions}
        />
      ) : null}
      <section aria-labelledby="portal-site">
        <h2 id="portal-site" className={HEADING}>
          {PORTAL.previewHeading}
        </h2>
        {review ? (
          <SiteReview
            companyId={company.id}
            siteId={site.id}
            spec={site.spec}
            slug={page}
            pages={pages}
            sectionCss={sectionCss}
            shownVersion={site.shownVersion}
            threads={review.threads}
            viewerId={review.viewerId}
            actions={review.actions}
          />
        ) : (
          <SitePreview
            spec={site.spec}
            slug={page}
            pages={pages}
            sectionCss={sectionCss}
          />
        )}
      </section>
      {notesBlock}
      {feedBlock}
      {children}
      <section aria-labelledby="portal-history">
        <h2 id="portal-history" className={HEADING}>
          {PORTAL.historyHeading}
        </h2>
        <p className="mb-2 text-muted-foreground">{PORTAL.historyIntro}</p>
        <nav aria-label={PORTAL.historyNav}>
          <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
            {site.history.map((entry) => {
              const shown = entry.version === site.shownVersion;
              return (
                <li key={entry.version}>
                  <Card
                    size="sm"
                    className="gap-1 px-4 py-2 break-words [overflow-wrap:anywhere]"
                  >
                    <strong>
                      {PORTAL.versionLabel(entry.version)}
                      {entry.version === site.latestVersion
                        ? ` (${PORTAL.latest})`
                        : ""}
                    </strong>
                    <span>{entry.summary || PORTAL.noSummary}</span>
                    <time
                      dateTime={entry.createdAt}
                      className="text-xs text-muted-foreground"
                    >
                      {when(entry.createdAt)}
                    </time>
                    {shown ? (
                      <span>{PORTAL.showing}</span>
                    ) : (
                      <Link
                        href={companyHref(company.id, {
                          site: sites.length > 1 ? site.id : undefined,
                          version:
                            entry.version === site.latestVersion
                              ? undefined
                              : entry.version,
                          page: page || undefined,
                        })}
                        className={LINK}
                        aria-label={PORTAL.viewVersion(entry.version)}
                      >
                        {PORTAL.viewVersion(entry.version)}
                      </Link>
                    )}
                  </Card>
                </li>
              );
            })}
          </ol>
        </nav>
        {site.historyTruncated ? (
          <p className="mt-2 text-muted-foreground">
            {PORTAL.historyTruncated(site.history.length)}
          </p>
        ) : null}
      </section>
    </>
  );
}
