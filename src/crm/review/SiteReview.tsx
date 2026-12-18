"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { sectionEntries } from "@/editor/outline";
import type { SiteSpec } from "@/spec";
import { renderPortalDocument } from "../portal/preview-document";
import type { ReviewMode } from "../portal/review-modes";
import type { Pin } from "../portal/preview-dom";
import { SitePreview, type PreviewPage } from "../portal/SitePreview";
import type { CommentThread } from "./comments";
import { MAX_QUOTE_LENGTH } from "./comments-limits";
import { REVIEW } from "./strings";
import styles from "./review.module.css";
import {
  CommentsPanel,
  type ReviewActions,
  type SectionChoice,
} from "./CommentsPanel";

export interface SiteReviewProps {
  projectId: string;
  siteId: string;
  spec: SiteSpec;
  slug: string;
  pages: PreviewPage[];
  sectionCss: readonly string[];
  shownVersion: number;
  threads: CommentThread[];
  viewerId: string;
  actions: ReviewActions;
}

/** Where a comment goes: a section (and a point on it, or words), or nothing (the whole site). */
interface Target {
  sectionId: string | null;
  point: { x: number; y: number } | null;
  quote: string | null;
  /** What was clicked, for the box's heading. */
  what: string | null;
}

/** Every section of the site, named so a person can tell two of a kind apart. */
function sectionChoices(spec: SiteSpec): SectionChoice[] {
  return spec.pages.flatMap((page) =>
    sectionEntries(spec, page.id)
      .filter((entry) => entry.visible && entry.drawn)
      .map((entry) => ({
        id: entry.id,
        pageSlug: page.slug,
        label: `${page.title || "Home"}: ${entry.label}${
          entry.hint ? `, “${entry.hint}”` : ""
        }`,
      })),
  );
}

/**
 * The preview and the comments, sharing one choice of place (X.25 Part B).
 * Check UI (the default): a click is a comment, Mark Up underlines words;
 * Check Functionality: the preview works like the site, and no comment box
 * shows. A phone shows the comment box as a sheet at the bottom, after a tap.
 */
export function SiteReview(props: SiteReviewProps) {
  const router = useRouter();
  const [mode, setMode] = useState<ReviewMode>("ui");
  const [markUp, setMarkUp] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sections = useMemo(() => sectionChoices(props.spec), [props.spec]);
  const shownSlug = renderPortalDocument(
    props.spec,
    props.slug,
    props.sectionCss,
  ).slug;
  const selected = target?.sectionId ?? null;
  const point = target?.point ?? null;

  // Numbers run through the open threads that have a point, in order.
  const numbered = props.threads.filter(
    (t) => t.resolvedAt === null && t.sectionId !== null && t.point !== null,
  );
  const pinNumbers = new Map(numbered.map((t, i) => [t.id, i + 1]));
  const pins: Pin[] = numbered
    .filter((t) => t.pageSlug === shownSlug)
    .map((t) => ({
      number: pinNumbers.get(t.id)!,
      sectionId: t.sectionId!,
      x: t.point!.x,
      y: t.point!.y,
    }));

  function chooseMode(next: ReviewMode) {
    setMode(next);
    setNotice(null);
    setTarget(null);
    setSheetOpen(false);
    if (next === "function") setMarkUp(false);
  }

  return (
    <div className={styles.reviewLayout}>
      <div className={styles.previewColumn}>
        <div className={styles.previewTools}>
          <fieldset className={styles.modes}>
            <legend className={styles.modesLegend}>
              {REVIEW.modes.legend}
            </legend>
            <label className={styles.mode}>
              <input
                type="radio"
                name={`${props.siteId}-mode`}
                value="ui"
                checked={mode === "ui"}
                onChange={() => chooseMode("ui")}
              />
              <span>
                <strong>{REVIEW.modes.ui}</strong>
                <span className={styles.modeHint}>{REVIEW.modes.uiHint}</span>
              </span>
            </label>
            <label className={styles.mode}>
              <input
                type="radio"
                name={`${props.siteId}-mode`}
                value="function"
                checked={mode === "function"}
                onChange={() => chooseMode("function")}
              />
              <span>
                <strong>{REVIEW.modes.functionality}</strong>
                <span className={styles.modeHint}>
                  {REVIEW.modes.functionalityHint}
                </span>
              </span>
            </label>
          </fieldset>
          {mode === "ui" ? (
            <button
              type="button"
              className={styles.markUp}
              aria-pressed={markUp}
              onClick={() => setMarkUp((on) => !on)}
            >
              {REVIEW.markUp}
            </button>
          ) : null}
        </div>
        {notice ? (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        ) : null}
        <SitePreview
          spec={props.spec}
          slug={props.slug}
          pages={props.pages}
          sectionCss={props.sectionCss}
          mode={mode}
          markup={markUp}
          selectedSectionId={selected}
          onSelectSection={(sectionId, where, what) => {
            setTarget({
              sectionId,
              point: where,
              quote: null,
              what: what ?? null,
            });
            setSheetOpen(true);
          }}
          onQuote={(sectionId, where, quote) => {
            setTarget({ sectionId, point: where, quote, what: null });
            setSheetOpen(true);
          }}
          onFormSent={() => setNotice(REVIEW.modes.notSent)}
          onQuoteRefused={() =>
            setNotice(REVIEW.modes.quoteTooLong(MAX_QUOTE_LENGTH))
          }
          pins={pins}
        />
      </div>
      <CommentsPanel
        projectId={props.projectId}
        siteId={props.siteId}
        shownVersion={props.shownVersion}
        threads={props.threads}
        sections={sections}
        viewerId={props.viewerId}
        actions={props.actions}
        selectedSectionId={selected}
        point={point}
        quote={target?.quote ?? null}
        what={target?.what ?? null}
        mode={mode}
        sheetOpen={sheetOpen}
        pinNumbers={pinNumbers}
        onSelectSection={(id) => {
          setTarget(
            id ? { sectionId: id, point: null, quote: null, what: null } : null,
          );
        }}
        onClearPoint={() =>
          setTarget((t) =>
            t
              ? { sectionId: t.sectionId, point: null, quote: null, what: null }
              : null,
          )
        }
        onWholeSite={() => {
          setTarget(null);
          setSheetOpen(true);
        }}
        onCancel={() => {
          setTarget(null);
          setSheetOpen(false);
        }}
        onSent={() => {
          setTarget(null);
          setSheetOpen(false);
        }}
        onShow={(thread) => {
          const page = props.pages.find((p) => p.slug === thread.pageSlug);
          if (page && page.slug !== shownSlug) {
            router.replace(page.href, { scroll: false });
          }
          setTarget({
            sectionId: thread.sectionId,
            point: null,
            quote: null,
            what: null,
          });
        }}
      />
    </div>
  );
}
