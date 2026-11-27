"use client";

import { useId, useMemo, useState } from "react";
import type { MediaItem, SiteSpec } from "@/spec";
import type { MediaEnv, MediaHost } from "./media-types";
import { DevicePicker } from "./DevicePicker";
import { DEFAULT_DEVICE, deviceWidth, type DeviceId } from "./devices";
import { PageList } from "./PageList";
import { PreviewPane } from "./PreviewPane";
import type { LibraryType } from "./section-starter";
import { SectionLibrary } from "./SectionLibrary";
import { SectionList } from "./SectionList";
import { SectionPanel } from "./SectionPanel";
import { TokenPanel } from "./TokenPanel";
import { VariantPicker } from "./VariantPicker";
import { pageEntries, sectionEntries } from "./outline";
import {
  addSection,
  canAdd,
  canMoveBy,
  changeVariant,
  moveSection,
  newMediaId,
  setSectionVisible,
  updateMediaItem,
  updateSectionContent,
  type ContentResult,
  type EditRefusal,
} from "./transforms";
import {
  initialSelection,
  reconcile,
  selectPage,
  selectSection,
  type Selection,
} from "./state";
import { SECTION_TYPE_LABEL, UI, variantName } from "./strings";
import styles from "./editor.module.css";

export interface EditorShellProps {
  /** The current spec of the site. Validated by the host (the repository or a fixture). */
  spec: SiteSpec;
  /** The text of the section stylesheets, read on the server (`readSectionCss`). */
  sectionCss: readonly string[];
  /**
   * How files are sent (P4.4), or `null`/absent when this host cannot take
   * uploads (the library and video links still work).
   */
  mediaHost?: MediaHost | null;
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
export function EditorShell({
  spec: initialSpec,
  sectionCss,
  mediaHost = null,
}: EditorShellProps) {
  // The draft: the spec with the team's edits, in memory only (P4.2). Saving,
  // versions and undo are P4.7; until then a reload starts again from the host's spec.
  const [spec, setDraft] = useState<SiteSpec>(initialSpec);
  // A different spec from the host (another site, a newer version) is a new
  // baseline: it replaces the draft. React's way to reset state on a prop change.
  const [baseline, setBaseline] = useState<SiteSpec>(initialSpec);
  if (baseline !== initialSpec) {
    setBaseline(initialSpec);
    setDraft(initialSpec);
  }
  const [chosen, setChosen] = useState<Selection>(() => initialSelection(spec));
  const [announcement, setAnnouncement] = useState("");
  // View state, not part of the spec: it never touches the draft (P4.6).
  const [device, setDevice] = useState<DeviceId>(DEFAULT_DEVICE);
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

  const labelOf = (sectionId: string) =>
    sections.find((section) => section.id === sectionId)?.label ?? "Section";

  const refusalText = (reason: EditRefusal) =>
    reason === "footer-last"
      ? UI.refusal.footerLast
      : reason === "unchanged"
        ? UI.refusal.unchanged
        : UI.refusal.other;

  /** Move to `toIndex` (its place in the list after the move). */
  const moveTo = (sectionId: string, toIndex: number) => {
    if (!page) return;
    const label = labelOf(sectionId);
    const result = moveSection(spec, page.id, sectionId, toIndex);
    if (!result.ok) {
      setAnnouncement(UI.notMoved(label, refusalText(result.reason)));
      return;
    }
    setDraft(result.spec);
    setAnnouncement(UI.moved(label, result.position, result.total));
  };

  const moveBy = (sectionId: string, step: -1 | 1) => {
    const from = sections.findIndex((section) => section.id === sectionId);
    if (from !== -1) moveTo(sectionId, from + step);
  };

  const dropOn = (draggedId: string, targetId: string) => {
    const to = sections.findIndex((section) => section.id === targetId);
    if (to !== -1) moveTo(draggedId, to);
  };

  const add = (type: LibraryType) => {
    if (!page) return;
    const result = addSection(spec, page.id, type, selection.sectionId);
    if (!result.ok) return;
    setDraft(result.spec);
    setChosen(selectSection(result.spec, selection, result.sectionId));
    setAnnouncement(
      UI.added(SECTION_TYPE_LABEL[type], result.position, result.total),
    );
  };

  const selectedEntry =
    sections.find((section) => section.id === selection.sectionId) ?? null;
  const selectedVariant =
    page?.sections.find((section) => section.id === selection.sectionId)
      ?.variant ?? null;

  const setVariant = (variant: string) => {
    if (!selectedEntry) return;
    const result = changeVariant(spec, selectedEntry.id, variant);
    if (!result.ok) return;
    setDraft(result.spec);
    setAnnouncement(
      UI.variantChanged(selectedEntry.label, variantName(variant)),
    );
  };

  const selectedSection =
    page?.sections.find((section) => section.id === selection.sectionId) ??
    null;
  const formContext = useMemo(
    () => ({
      pages: spec.pages.map(({ id, title }) => ({ id, title })),
    }),
    [spec.pages],
  );

  /** A change of copy from the form: into the draft when the schema accepts it. */
  const editContent = (
    sectionId: string,
    content: unknown,
    extra?: { addMedia?: MediaItem },
  ): ContentResult => {
    const result = updateSectionContent(spec, sectionId, content, extra);
    if (result.ok) setDraft(result.spec);
    return result;
  };

  const mediaEnv: MediaEnv = useMemo(
    () => ({
      library: spec.mediaLibrary,
      host: mediaHost,
      newId: (kind) => newMediaId(spec, kind),
      updateItem: (id, patch) => {
        const result = updateMediaItem(spec, id, patch);
        if (result.ok) setDraft(result.spec);
        return result.ok || result.reason === "unchanged";
      },
    }),
    [spec, mediaHost],
  );

  const setVisible = (sectionId: string, visible: boolean) => {
    const result = setSectionVisible(spec, sectionId, visible);
    if (!result.ok) return;
    setDraft(result.spec);
    setAnnouncement(
      UI.form.visibleChanged(selectedEntry?.label ?? "Section", visible),
    );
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

      <p className={styles.note}>{UI.notSaved}</p>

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
            canMove={(id, step) => canMoveBy(spec, page.id, id, step)}
            onMove={moveBy}
            onDrop={dropOn}
          />
          <VariantPicker
            section={selectedEntry}
            variant={selectedVariant}
            onChange={setVariant}
          />
          <SectionLibrary
            canAdd={(type) => canAdd(spec, page.id, type)}
            onAdd={add}
          />
        </section>

        <SectionPanel
          section={selectedSection}
          entry={selectedEntry}
          context={formContext}
          onContent={editContent}
          media={mediaEnv}
          onVisible={setVisible}
          announce={setAnnouncement}
        />

        <TokenPanel spec={spec} onSpec={setDraft} announce={setAnnouncement} />
      </div>

      <section aria-labelledby={previewId} className={styles.preview}>
        {/* tabIndex -1: the skip link moves focus here, in every browser. */}
        <h2 id={previewId} tabIndex={-1} className={styles.heading}>
          {UI.previewHeading}
        </h2>
        <p className={styles.help}>{UI.previewHelp}</p>
        <DevicePicker
          device={device}
          onChange={(next) => {
            setDevice(next);
            setAnnouncement(
              UI.device.chosen(UI.device[next], deviceWidth(next)),
            );
          }}
        />
        <PreviewPane
          spec={spec}
          slug={page.slug}
          pageTitle={page.title}
          sectionCss={sectionCss}
          selectedSectionId={selection.sectionId}
          device={device}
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
