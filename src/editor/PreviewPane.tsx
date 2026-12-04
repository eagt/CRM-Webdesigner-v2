"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SiteSpec } from "@/spec";
import { deviceWidth, type DeviceId } from "./devices";
import { UI } from "./strings";
import {
  findSectionElement,
  pageSlugOfHref,
  sectionIdOf,
  showSelection,
} from "./preview-dom";
import {
  findEditableText,
  readEditedText,
  textMode,
  type Path,
  type TextTarget,
} from "./inline-edit";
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
  /**
   * A click inside a section of the preview selects it, wherever in the
   * section it lands. Without it the preview only shows.
   */
  onSelectSection?: ((sectionId: string) => void) | undefined;
  /**
   * Text typed straight on the preview: the section, the path of the string in
   * its content and the new text. Returns whether the edit was accepted; when
   * not, the old text is put back. Without it the preview text is not editable.
   */
  onEditText?:
    ((sectionId: string, path: Path, value: string) => boolean) | undefined;
  /**
   * The text, or the words in it, that the person has chosen to style
   * (P3.17): the whole text when it is clicked, the selected words when some
   * are selected. Stays reported after the text is left, so the panel can act on it.
   */
  onTextTarget?: ((target: TextTarget) => void) | undefined;
  /** A link to another page of the site was followed inside the preview. */
  onOpenPage: (slug: string) => void;
  /** The device size (P4.6): the frame's width. Default: as wide as the pane. */
  device?: DeviceId;
  /** The theme to show a site with a dark theme in (P3.20a). */
  theme?: "light" | "dark";
  /**
   * A post whose own page is shown instead of the page (P8.5b), drafts too.
   * A link to a page of the site, "All posts" included, opens that page.
   */
  postId?: string | null;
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
 * link does nothing. A click inside a section selects that section (a link or
 * button in it is never followed), so a section can be chosen from the page
 * itself, not only from the list. Keyboard focus stays with the person: a link followed by
 * keyboard reloads the frame, so focus is put back on the frame itself.
 */
export function PreviewPane({
  spec,
  slug,
  pageTitle,
  sectionCss,
  selectedSectionId,
  onOpenPage,
  onSelectSection,
  onEditText,
  onTextTarget,
  device = "desktop",
  theme,
  postId = null,
}: PreviewPaneProps) {
  const width = deviceWidth(device);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const attachedTo = useRef<HTMLElement | null>(null);
  const refocus = useRef(false);
  const edited = useRef(false);
  /** The selection came from a click in the preview: it is already in view. */
  const pickedHere = useRef(false);
  /** How far a post's page was scrolled (P8.5b): typing in its body redraws it. */
  const postScroll = useRef(0);
  const shown = useRef<{
    html: string | null;
    slug: string;
    postId: string | null;
  }>({
    html: null,
    slug,
    postId,
  });

  const preview = useMemo(
    () => renderPreviewDocument(spec, slug, sectionCss, { theme, postId }),
    [spec, slug, sectionCss, theme, postId],
  );

  // The same page drawn again from a changed spec is an edit (P4.2).
  useEffect(() => {
    const before = shown.current;
    edited.current =
      before.html !== null &&
      before.slug === slug &&
      before.postId === postId &&
      before.html !== preview.html;
    shown.current = { html: preview.html, slug, postId };
  }, [preview.html, slug, postId]);

  // Always the newest values, for handlers set up once per document.
  const latest = useRef({
    preview,
    slug,
    postId,
    selectedSectionId,
    spec,
    onOpenPage,
    onSelectSection,
    onEditText,
    onTextTarget,
  });
  useEffect(() => {
    latest.current = {
      preview,
      slug,
      postId,
      selectedSectionId,
      spec,
      onOpenPage,
      onSelectSection,
      onEditText,
      onTextTarget,
    };
  });

  const select = useCallback((doc: Document, scroll: boolean) => {
    const { preview: current, selectedSectionId: id } = latest.current;
    showSelection(doc, current.plan, id, { color: highlightColor(), scroll });
  }, []);

  /** Makes the clicked text typeable; the new text goes to the spec when focus leaves it. */
  const startTextEdit = useCallback(
    (
      doc: Document,
      sectionId: string,
      clicked: Element | null,
      links = false,
    ) => {
      const {
        spec: current,
        preview: shown,
        onEditText: commit,
      } = latest.current;
      if (!commit || !clicked) return;
      const section = current.pages
        .flatMap((page) => page.sections)
        .find((candidate) => candidate.id === sectionId);
      const sectionElement = findSectionElement(doc, shown.plan, sectionId);
      if (!section || !sectionElement) return;
      const hit = findEditableText(sectionElement, clicked, section.content, {
        links,
      });
      if (!hit) return;
      const { element, path, value, paragraph } = hit;
      // P3.20b: the text is read back by paragraphs (or lines), so Enter can
      // start a new one; one paragraph of a long text is edited on its own and
      // replaces only its stretch of the stored text.
      const mode = paragraph ? "paragraphs" : textMode(path);
      const base = paragraph?.start ?? 0;
      const stored = (typed: string) =>
        paragraph
          ? value.slice(0, paragraph.start) + typed + value.slice(paragraph.end)
          : typed;
      const originalHtml = element.innerHTML;
      const before = readEditedText(element, mode).text;
      const html = element as HTMLElement;
      const whiteSpace = html.style.whiteSpace;
      let finished = false;
      const dotted = path.join(".");
      // The chosen words, as offsets into the stored text: the selection
      // inside this element, or the whole text when nothing is selected.
      const report = () => {
        const read = readEditedText(element, mode);
        let start = 0;
        let end = read.text.length;
        const range = doc.getSelection()?.rangeCount
          ? doc.getSelection()!.getRangeAt(0)
          : null;
        if (
          range &&
          !range.collapsed &&
          element.contains(range.startContainer) &&
          element.contains(range.endContainer)
        ) {
          start = read.offsetOf(range.startContainer, range.startOffset);
          end = read.offsetOf(range.endContainer, range.endOffset);
        }
        latest.current.onTextTarget?.({
          sectionId,
          path: dotted,
          start: base + start,
          end: base + end,
          text: read.text.slice(start, end),
        });
      };
      const onSelection = () => {
        if (!finished) report();
      };
      doc.addEventListener("selectionchange", onSelection);
      const finish = () => {
        finished = true;
        element.removeAttribute("contenteditable");
        html.style.whiteSpace = whiteSpace;
        element.removeEventListener("focusout", onBlur);
        element.removeEventListener("keydown", onKey);
        doc.removeEventListener("selectionchange", onSelection);
      };
      function onBlur() {
        if (finished) return;
        finish();
        const next = readEditedText(element, mode).text;
        if (next === before) return;
        if (!commit?.(sectionId, path, stored(next))) {
          element.innerHTML = originalHtml;
        }
      }
      function onKey(event: Event) {
        const { key, ctrlKey, metaKey } = event as KeyboardEvent;
        if (key === "Escape") {
          finish();
          element.innerHTML = originalHtml;
        } else if (
          key === "Enter" &&
          (mode === "single" || ctrlKey || metaKey)
        ) {
          // A one-line text, or Ctrl/Cmd+Enter: done. In a long text or an
          // address a plain Enter starts a new paragraph or line.
          event.preventDefault();
          html.blur();
        }
      }
      // Words selected by dragging, before this click made the text editable:
      // making it editable and focusing it would move the caret and lose them.
      const picked = doc.getSelection();
      const chosen =
        picked?.rangeCount && !picked.getRangeAt(0).collapsed
          ? picked.getRangeAt(0).cloneRange()
          : null;
      element.setAttribute("contenteditable", "plaintext-only");
      // A new line typed in a long text shows as one while typing.
      if (mode !== "single") html.style.whiteSpace = "pre-wrap";
      element.addEventListener("focusout", onBlur);
      element.addEventListener("keydown", onKey);
      (element as HTMLElement).focus();
      if (
        chosen &&
        element.contains(chosen.startContainer) &&
        element.contains(chosen.endContainer)
      ) {
        picked?.removeAllRanges();
        picked?.addRange(chosen);
      }
      report();
    },
    [],
  );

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
    const view = doc.defaultView;
    view?.addEventListener("scroll", () => {
      if (latest.current.postId !== null) postScroll.current = view.scrollY;
    });
    root.addEventListener("click", (event) => {
      const clicked = event.target as Element | null;
      const link = clicked?.closest?.("a");
      const href = link?.getAttribute("href") ?? null;
      if (link && href?.startsWith("#")) {
        // A one-page site's header link points at a page's group. The frame
        // has no script, and a bare "#id" would navigate the frame itself (to
        // the editor, which shows "Loading…"), so scroll to the group here.
        const group = latest.current.preview.plan.groups?.find(
          (candidate) => candidate.id === href.slice(1),
        );
        if (group) {
          event.preventDefault();
          doc.getElementById(group.id)?.scrollIntoView({ block: "start" });
          const page = latest.current.spec.pages.find(
            (candidate) => candidate.id === group.pageId,
          );
          if (page && page.slug !== latest.current.slug) {
            latest.current.onOpenPage(page.slug);
          }
        }
        // Any other link inside the same page (the skip link) works as usual.
        return;
      }
      // Inside a section, a click selects that section, a link or button
      // included; the link is never followed. In the header, a page link opens
      // that page.
      const sectionId = latest.current.onSelectSection
        ? sectionIdOf(doc, latest.current.preview.plan, clicked)
        : null;
      if (sectionId !== null) {
        // A click on the text being typed in is the caret moving: leave it
        // (a link or button being typed in is still never followed).
        if (clicked?.closest("[contenteditable]")) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        pickedHere.current = sectionId !== latest.current.selectedSectionId;
        latest.current.onSelectSection?.(sectionId);
        startTextEdit(doc, sectionId, clicked);
        return;
      }
      if (!link) return;
      event.preventDefault();
      const target = pageSlugOfHref(href);
      // From a post's page, any page of the site opens, its blog's page too.
      if (
        target !== null &&
        (target !== latest.current.slug || latest.current.postId !== null)
      ) {
        refocus.current = true;
        latest.current.onOpenPage(target);
      }
    });
    // A double click on a button or link label types in the label.
    root.addEventListener("dblclick", (event) => {
      const clicked = event.target as Element | null;
      if (!clicked?.closest?.("a, button")) return;
      const sectionId = sectionIdOf(doc, latest.current.preview.plan, clicked);
      if (sectionId === null || clicked.closest("[contenteditable]")) return;
      event.preventDefault();
      pickedHere.current = sectionId !== latest.current.selectedSectionId;
      latest.current.onSelectSection?.(sectionId);
      startTextEdit(doc, sectionId, clicked, true);
    });
    // A reload caused by an edit (a move, a new layout) starts at the top:
    // bring the selected section back into view. Showing a page does not scroll.
    if (latest.current.postId !== null) {
      // A post's page has no section to bring into view: an edit keeps the
      // place being read; another post starts at the top.
      if (edited.current) view?.scrollTo(0, postScroll.current);
      else postScroll.current = 0;
    } else {
      select(doc, edited.current);
    }
    edited.current = false;
    if (refocus.current) {
      refocus.current = false;
      frameRef.current?.focus();
    }
  }, [select, startTextEdit]);

  // The frame may have finished loading before React attached `onLoad`
  // (the page was server-rendered), so look once on mount.
  useEffect(() => {
    attach();
  }, [attach]);

  // A new selection: outline it and bring it into view.
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc || attachedTo.current !== doc.documentElement) return;
    // A click in the preview must not move the page under the person's cursor
    // (a double click or a drag would land somewhere else); a choice made in
    // the list brings the section into view.
    const scroll = !pickedHere.current;
    pickedHere.current = false;
    select(doc, scroll);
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
        title={
          postId === null
            ? UI.previewFrame(pageTitle)
            : UI.previewPost(pageTitle)
        }
        srcDoc={preview.html}
        sandbox="allow-same-origin"
        onLoad={attach}
      />
    </div>
  );
}
