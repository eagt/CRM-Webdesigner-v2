"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SiteSpec } from "@/spec";
import { deviceWidth, type DeviceId } from "./devices";
import { UI } from "./strings";
import { pageSlugOfHref, showSelection } from "./preview-dom";
import { renderPreviewDocument } from "./preview-document";
import styles from "./editor.module.css";

export interface PreviewPaneProps {
  spec: SiteSpec;
  /** The page shown, by slug (`""` is the home page). */
  slug: string;
  pageTitle: string;
  /** The text of the section stylesheets (read on the server). */
  sectionCss: readonly string[];
  /** The selected section, shown with an outline and scrolled into view. */
  selectedSectionId: string | null;
  /** A link to another page of the site was followed inside the preview. */
  onOpenPage: (slug: string) => void;
  /** The device size (P4.6): the frame's width. Default: as wide as the pane. */
  device?: DeviceId;
}

/** The editor's own highlight colour: read from its token, never from the site. */
function highlightColor(): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue("--crm-color-primary")
    .trim();
}

/**
 * The live preview: the current page, drawn by the real renderer, in a frame.
 *
 * A frame (not a component in the editor's own page) because the site's
 * stylesheet styles `:root` and `body`, and its width must answer the
 * pane's width, not the editor's, so the page's media queries work like they
 * do on a phone (`device` sets the width, P4.6).
 *
 * The frame is `sandbox="allow-same-origin"`: no script of the preview can
 * run, no form can be sent and no link can leave. The editor, which is in the
 * same origin on purpose, reads the document to find links and sections.
 * Following a link to another page of the site selects that page; any other
 * link does nothing. Keyboard focus stays with the person: a link followed by
 * keyboard reloads the frame, so focus is put back on the frame itself.
 */
export function PreviewPane({
  spec,
  slug,
  pageTitle,
  sectionCss,
  selectedSectionId,
  onOpenPage,
  device = "desktop",
}: PreviewPaneProps) {
  const width = deviceWidth(device);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const attachedTo = useRef<HTMLElement | null>(null);
  const refocus = useRef(false);
  const edited = useRef(false);
  const shown = useRef<{ html: string | null; slug: string }>({
    html: null,
    slug,
  });

  const preview = useMemo(
    () => renderPreviewDocument(spec, slug, sectionCss),
    [spec, slug, sectionCss],
  );

  // The same page drawn again from a changed spec is an edit (P4.2).
  useEffect(() => {
    const before = shown.current;
    edited.current =
      before.html !== null &&
      before.slug === slug &&
      before.html !== preview.html;
    shown.current = { html: preview.html, slug };
  }, [preview.html, slug]);

  // Always the newest values, for handlers set up once per document.
  const latest = useRef({ preview, slug, selectedSectionId, onOpenPage });
  useEffect(() => {
    latest.current = { preview, slug, selectedSectionId, onOpenPage };
  });

  const select = useCallback((doc: Document, scroll: boolean) => {
    const { preview: current, selectedSectionId: id } = latest.current;
    showSelection(doc, current.plan, id, { color: highlightColor(), scroll });
  }, []);

  /** Called for every document the frame loads (and once on mount, see below). */
  const attach = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    // Not the empty document a frame starts with, and not one still loading.
    if (!doc?.body || doc.readyState === "loading") return;
    if (doc.body.childElementCount === 0) return;
    // Each page the frame loads has its own root element, which takes the
    // listener with it when the page is replaced.
    const root = doc.documentElement;
    if (attachedTo.current === root) return;
    attachedTo.current = root;
    root.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest?.("a");
      if (!link) return;
      const href = link.getAttribute("href");
      // A link inside the same page (the skip link) works as usual.
      if (href?.startsWith("#")) return;
      event.preventDefault();
      const target = pageSlugOfHref(href);
      if (target !== null && target !== latest.current.slug) {
        refocus.current = true;
        latest.current.onOpenPage(target);
      }
    });
    // A reload caused by an edit (a move, a new layout) starts at the top:
    // bring the selected section back into view. Showing a page does not scroll.
    select(doc, edited.current);
    edited.current = false;
    if (refocus.current) {
      refocus.current = false;
      frameRef.current?.focus();
    }
  }, [select]);

  // The frame may have finished loading before React attached `onLoad`
  // (the page was server-rendered), so look once on mount.
  useEffect(() => {
    attach();
  }, [attach]);

  // A new selection: outline it and bring it into view.
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (doc && attachedTo.current === doc.documentElement) select(doc, true);
  }, [selectedSectionId, select]);

  return (
    <div className={styles.previewViewport}>
      <iframe
        ref={frameRef}
        className={styles.frame}
        data-device={device}
        // content-box: the device's width is the page's viewport, inside the frame's border.
        style={
          width === null
            ? undefined
            : { width: `${width}px`, boxSizing: "content-box" }
        }
        title={UI.previewFrame(pageTitle)}
        srcDoc={preview.html}
        sandbox="allow-same-origin"
        onLoad={attach}
      />
    </div>
  );
}
