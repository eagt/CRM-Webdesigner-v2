import Link from "next/link";
import authStyles from "../auth/auth.module.css";
import styles from "./portal.module.css";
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
  role = "client",
  review,
  reviewState,
  notes,
  feed,
  children,
}: CompanyScreenProps) {
  if (!outcome.ok) {
    return (
      <p role="alert" className={authStyles.error}>
        {outcome.code === "not_found" ? PORTAL.notFound : PORTAL.failed}
      </p>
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
        <CompanyHeader company={company} role={role} />
        <SiteTabs companyId={company.id} sites={sites} role={role} />
        <p className={authStyles.intro}>{PORTAL.noSite}</p>
        {questionnaireHref ? (
          <Link href={questionnaireHref} className={authStyles.link}>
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
      <CompanyHeader company={company} siteId={site.id} role={role} />
      <SiteTabs
        companyId={company.id}
        sites={sites}
        selectedId={site.id}
        role={role}
      />
      {role !== "client" ? (
        <section aria-label={PORTAL.tools.title} className={styles.tools}>
          <h2 className={styles.siteHeading}>
            {siteIsWritten(site.spec)
              ? PORTAL.tools.written(siteNumber)
              : PORTAL.tools.noText(siteNumber)}
          </h2>
          <div className={styles.actionRow}>
            {siteIsWritten(site.spec) ? null : (
              <Link
                href={`/sites/${site.id}/continue`}
                className={styles.solidButton}
              >
                {PORTAL.tools.writeSite}
              </Link>
            )}
            <Link
              href={`/sites/${site.id}/editor`}
              className={styles.solidButton}
            >
              {PORTAL.tools.openEditor}
            </Link>
            <Link
              href={`/sites/${site.id}/answers`}
              className={styles.dashedButton}
            >
              {PORTAL.tools.editAnswers}
            </Link>
            {readSourceUrl(site.spec.source) ? (
              <Link
                href={`/sites/${site.id}/import-again`}
                className={styles.dashedButton}
              >
                {PORTAL.tools.importAgain}
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}
      {outcome.versionMissing ? (
        <p role="status" className={authStyles.hint}>
          {PORTAL.versionMissing}
        </p>
      ) : null}
      {isOld ? (
        <p role="status" className={styles.oldNotice}>
          {PORTAL.viewingOld(site.shownVersion, site.latestVersion)}{" "}
          <Link
            href={companyHref(company.id, {
              site: sites.length > 1 ? site.id : undefined,
              page: page || undefined,
            })}
            className={authStyles.link}
          >
            {PORTAL.backToLatest}
          </Link>
        </p>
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
        <h2 id="portal-site" className={styles.heading}>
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
        <h2 id="portal-history" className={styles.heading}>
          {PORTAL.historyHeading}
        </h2>
        <p className={authStyles.hint}>{PORTAL.historyIntro}</p>
        <nav aria-label={PORTAL.historyNav}>
          <ol className={styles.history}>
            {site.history.map((entry) => {
              const shown = entry.version === site.shownVersion;
              return (
                <li key={entry.version} className={styles.historyItem}>
                  <strong>
                    {PORTAL.versionLabel(entry.version)}
                    {entry.version === site.latestVersion
                      ? ` (${PORTAL.latest})`
                      : ""}
                  </strong>
                  <span>{entry.summary || PORTAL.noSummary}</span>
                  <time dateTime={entry.createdAt}>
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
                      className={authStyles.link}
                      aria-label={PORTAL.viewVersion(entry.version)}
                    >
                      {PORTAL.viewVersion(entry.version)}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        {site.historyTruncated ? (
          <p className={authStyles.hint}>
            {PORTAL.historyTruncated(site.history.length)}
          </p>
        ) : null}
      </section>
    </>
  );
}
