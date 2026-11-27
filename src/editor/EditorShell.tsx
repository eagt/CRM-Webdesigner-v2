"use client";

import { useId, useMemo, useState } from "react";
import type { SiteSpec } from "@/spec";
import { PageList } from "./PageList";
import { PreviewPane } from "./PreviewPane";
import { SectionList } from "./SectionList";
import { pageEntries, sectionEntries } from "./outline";
import {
  initialSelection,
  reconcile,
  selectPage,
  selectSection,
  type Selection,
} from "./state";
import { UI } from "./strings";
import styles from "./editor.module.css";

export interface EditorShellProps {
  /** The current spec of the site. Validated by the host (the repository or a fixture). */
  spec: SiteSpec;
  /** The text of the section stylesheets, read on the server (`readSectionCss`). */
  sectionCss: readonly string[];
}

/**
 * The editor shell (P4.1): the pages of a site, the sections of the selected
 * page, and a live preview of that page. It is a page of its own (`<main>`):
 * the host puts nothing around it. It reads nothing and saves nothing: the
 * spec comes in as a prop, so where it is loaded from (a stored site, a
 * fixture) and who may see it are the host's to decide, and editing it is
 * for P4.2 onwards.
 *
 * Landmarks: `main`, a `navigation` for the pages, and a labelled region each
 * for the sections and the preview. "Skip to the preview" is the first
 * control. A change of selection is announced in a polite live region, and
 * focus is never moved by it: the person stays on the button they used.
 */
export function EditorShell({ spec, sectionCss }: EditorShellProps) {
  const [chosen, setChosen] = useState<Selection>(() => initialSelection(spec));
  const [announcement, setAnnouncement] = useState("");
  const ids = useId();
  const pagesId = `${ids}-pages`;
  const sectionsId = `${ids}-sections`;
  const previewId = `${ids}-preview`;

  // Repaired against the spec on every render, so a stale selection never shows.
  const selection = reconcile(spec, chosen);
  const pages = useMemo(() => pageEntries(spec), [spec]);
  const sections = useMemo(
    () => sectionEntries(spec, selection.pageId),
    [spec, selection.pageId],
  );
  const page = spec.pages.find(
    (candidate) => candidate.id === selection.pageId,
  );

  const openPage = (pageId: string) => {
    const next = selectPage(spec, selection, pageId);
    const target = spec.pages.find((candidate) => candidate.id === next.pageId);
    setChosen(next);
    if (target) {
      setAnnouncement(UI.pageSelected(target.title, target.sections.length));
    }
  };

  const openSection = (sectionId: string) => {
    setChosen(selectSection(spec, selection, sectionId));
    const index = sections.findIndex((section) => section.id === sectionId);
    const entry = sections[index];
    if (!entry) return;
    const say = entry.drawn ? UI.sectionSelected : UI.sectionSelectedNotShown;
    setAnnouncement(say(entry.label, index + 1, sections.length));
  };

  if (!page) {
    return (
      <main className={styles.shell}>
        <h1 className={styles.title}>{UI.title(spec.meta.name)}</h1>
        <p className={styles.empty}>{UI.noPages}</p>
      </main>
    );
  }

  return (
    <main className={styles.shell}>
      <a className={styles.skip} href={`#${previewId}`}>
        {UI.skipToPreview}
      </a>
      <h1 className={styles.title}>{UI.title(spec.meta.name)}</h1>

      <div className={styles.sidebar}>
        <nav aria-labelledby={pagesId} className={styles.panel}>
          <h2 id={pagesId} className={styles.heading}>
            {UI.pagesHeading}
          </h2>
          <PageList
            pages={pages}
            selectedPageId={selection.pageId}
            onSelect={openPage}
          />
        </nav>

        <section aria-labelledby={sectionsId} className={styles.panel}>
          <h2 id={sectionsId} className={styles.heading}>
            {UI.sectionsHeading(page.title)}
          </h2>
          <SectionList
            sections={sections}
            selectedSectionId={selection.sectionId}
            onSelect={openSection}
          />
        </section>
      </div>

      <section aria-labelledby={previewId} className={styles.preview}>
        {/* tabIndex -1: the skip link moves focus here, in every browser. */}
        <h2 id={previewId} tabIndex={-1} className={styles.heading}>
          {UI.previewHeading}
        </h2>
        <p className={styles.help}>{UI.previewHelp}</p>
        <PreviewPane
          spec={spec}
          slug={page.slug}
          pageTitle={page.title}
          sectionCss={sectionCss}
          selectedSectionId={selection.sectionId}
          onOpenPage={(slug) => {
            const target = spec.pages.find(
              (candidate) => candidate.slug === slug,
            );
            if (target) openPage(target.id);
          }}
        />
      </section>

      <p role="status" className={styles.visuallyHidden}>
        {announcement}
      </p>
    </main>
  );
}
