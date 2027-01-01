"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { SiteSpec } from "@/spec";
import { deviceWidth, type DeviceId } from "./devices";
import { UI } from "./strings";
import { dragPatch, type BoxEdge, type TextBoxPatch } from "./text-box";
import {
  findSectionElement,
  HEADER_ELEMENT,
  HEADER_SELECTION,
  pageSlugOfHref,
  patchDocument,
  revealSection,
  sectionIdOf,
  showSelection,
} from "./preview-dom";
import { findQuoteRange, showQuote } from "./comment-highlight";
import { CommentAnchor } from "./CommentAnchor";
import {
  findEditableText,
  findTextElement,
  readEditedText,
  textMode,
  type Path,
  type TextTarget,
} from "./inline-edit";
import {
  renderPreviewDocument,
  type PreviewDocument,
} from "./preview-document";
import { cn } from "@/lib/utils";

/** A device wider than the pane scrolls sideways: the frame keeps its true width. */
const VIEWPORT = "relative overflow-x-auto";

/** The preview frame (UI4.7c): its height grows from 64rem, as the portal's does. */
const FRAME =
  "mx-auto block h-[var(--crm-preview-height)] w-full max-w-none rounded-lg border border-border bg-card lg:h-[var(--crm-preview-height-wide)]";

/** X.17: the layer of drag handles over the frame, on the edges of the chosen text. */
const BOX_LAYER = "pointer-events-none absolute inset-0";

/** One drag handle: a ring the colour of the editor's primary on a plain dot. */
const BOX_HANDLE =
  "pointer-events-auto absolute -mt-[7px] -ml-[7px] size-3.5 touch-none rounded-full border-2 border-primary bg-background";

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
  /** The header was clicked (X.14), other than a link to another page. */
  onSelectHeader?: (() => void) | undefined;
  /**
   * Text typed straight on the preview: the section, the path of the string in
   * its content and the new text. Called as the person types, so the panels
   * show it at once. Returns whether the edit was accepted; when nothing typed
   * was accepted, the old text is put back. Without it the preview text is not
   * editable.
   */
  onEditText?:
    ((sectionId: string, path: Path, value: string) => boolean) | undefined;
  /**
   * The text, or the words in it, that the person has chosen to style
   * (P3.17): the whole text when it is clicked, the selected words when some
   * are selected. Stays reported after the text is left, so the panel can act on it.
   */
  onTextTarget?: ((target: TextTarget) => void) | undefined;
  /**
   * The box of a text changed by dragging its edges (X.17): the same change as
   * the panel's. Without it no handles are drawn.
   */
  onBoxText?:
    | ((sectionId: string, path: string, patch: TextBoxPatch) => void)
    | undefined;
  /**
   * The words of the chosen comment, marked in their section (or the header,
   * `HEADER_SELECTION`) without changing the page. `null`: nothing marked.
   */
  quote?: { sectionId: string; text: string } | null | undefined;
  /**
   * The chosen comment's box, held on the preview under its words (or under
   * its section; `sectionId: null` is the whole site, at the top). `null`: no box.
   */
  commentBox?:
    | {
        sectionId: string | null;
        text: string | null;
        content: React.ReactNode;
      }
    | null
    | undefined;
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

/** The sections drawn, in order: changes when one is added, moved or removed. */
const orderOf = ({ plan }: PreviewDocument) =>
  [...plan.main, ...plan.footers].map((section) => section.id).join(" ");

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
  quote = null,
  commentBox = null,
  onOpenPage,
  onSelectSection,
  onSelectHeader,
  onEditText,
  onTextTarget,
  onBoxText,
  device = "desktop",
  theme,
  postId = null,
}: PreviewPaneProps) {
  const width = deviceWidth(device);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const attachedTo = useRef<HTMLElement | null>(null);
  const refocus = useRef(false);
  /** The selection came from a click in the preview: it is already in view. */
  const pickedHere = useRef(false);

  const preview = useMemo(
    () => renderPreviewDocument(spec, slug, sectionCss, { theme, postId }),
    [spec, slug, sectionCss, theme, postId],
  );

  // The document the frame starts with. Later ones are put there by the effect
  // below, so React never reloads the frame on its own.
  const [firstHtml] = useState(preview.html);
  /** What the frame shows, or is loading. */
  const shown = useRef({
    html: firstHtml,
    order: orderOf(preview),
    slug,
    postId,
    loading: false,
  });
  /** The text the drag handles are drawn around (X.17). */
  const [boxTarget, setBoxTarget] = useState<{
    sectionId: string;
    path: string;
    element: Element;
  } | null>(null);
  // True while text is typed on the page: the typed words are already there,
  // and drawing the page again would lose the caret.
  const [typing, setTyping] = useState(false);

  // Always the newest values, for handlers set up once per document.
  const latest = useRef({
    preview,
    slug,
    postId,
    selectedSectionId,
    quote,
    spec,
    onOpenPage,
    onSelectSection,
    onSelectHeader,
    onEditText,
    onTextTarget,
    onBoxText,
  });
  useLayoutEffect(() => {
    latest.current = {
      preview,
      slug,
      postId,
      selectedSectionId,
      quote,
      spec,
      onOpenPage,
      onSelectSection,
      onSelectHeader,
      onEditText,
      onTextTarget,
      onBoxText,
    };
  });

  const select = useCallback((doc: Document, scroll: boolean) => {
    const {
      preview: current,
      selectedSectionId: id,
      quote: words,
    } = latest.current;
    showSelection(doc, current.plan, id, { color: highlightColor(), scroll });
    // The chosen comment's words, in the section they were read from.
    const where = words
      ? findSectionElement(doc, current.plan, words.sectionId)
      : null;
    showQuote(
      doc,
      where && words ? findQuoteRange(where, words.text) : null,
      highlightColor(),
    );
  }, []);

  /** Makes the clicked text typeable; the new text goes to the spec as it is typed. */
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
        onEditText: editable,
      } = latest.current;
      if (!editable || !clicked) return;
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
      /** The last typed text the draft accepted. */
      let sent = before;
      const offer = (text: string) =>
        latest.current.onEditText?.(sectionId, path, text) ?? false;
      const send = (typed: string) => {
        const accepted = offer(stored(typed));
        if (accepted) sent = typed;
        return accepted;
      };
      const onInput = () => {
        const next = readEditedText(element, mode).text;
        if (finished || next === sent) return;
        setTyping(true);
        send(next);
      };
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
        setBoxTarget({ sectionId, path: dotted, element });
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
        element.removeEventListener("input", onInput);
        element.removeEventListener("keydown", onKey);
        doc.removeEventListener("selectionchange", onSelection);
      };
      function onBlur() {
        if (finished) return;
        finish();
        const next = readEditedText(element, mode).text;
        if (next !== sent && !send(next) && sent === before) {
          element.innerHTML = originalHtml;
        }
        setTyping(false);
      }
      function onKey(event: Event) {
        const { key, ctrlKey, metaKey } = event as KeyboardEvent;
        if (key === "Escape") {
          finish();
          element.innerHTML = originalHtml;
          if (sent !== before) offer(value);
          setTyping(false);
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
      element.addEventListener("input", onInput);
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
    root.addEventListener("click", (event) => {
      const clicked = event.target as Element | null;
      const link = clicked?.closest?.("a");
      const href = link?.getAttribute("href") ?? null;
      if (clicked?.closest?.(HEADER_ELEMENT)) {
        const to = pageSlugOfHref(href);
        const leaves =
          (to !== null && to !== latest.current.slug) || href?.startsWith("#");
        if (!leaves && latest.current.onSelectHeader) {
          event.preventDefault();
          pickedHere.current =
            latest.current.selectedSectionId !== HEADER_SELECTION;
          latest.current.onSelectHeader();
          return;
        }
      }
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
        // A "#id" link inside a section (a button that points at the contact
        // section) selects that section below, and is never followed: the
        // frame would load the editor page. Any other link inside the same
        // page (the skip link) works as usual.
        const inSection =
          latest.current.onSelectSection &&
          sectionIdOf(doc, latest.current.preview.plan, clicked) !== null;
        if (!inSection) return;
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
    shown.current.loading = false;
    // A post's page has no section to bring into view.
    if (latest.current.postId === null) select(doc, false);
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

  // The page changed. An edit of the page shown is made in place, so it stays
  // where the person is reading; another page or post loads the frame.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const was = shown.current;
    const samePage = was.slug === slug && was.postId === postId;
    if (!frame || (samePage && (typing || was.html === preview.html))) return;
    const doc = frame.contentDocument;
    const loaded =
      !was.loading && !!doc && attachedTo.current === doc.documentElement;
    const order = orderOf(preview);
    shown.current = {
      html: preview.html,
      order,
      slug,
      postId,
      loading: !loaded,
    };
    if (!samePage || !loaded) {
      frame.setAttribute("srcdoc", preview.html);
      return;
    }
    patchDocument(doc, preview.html);
    if (postId !== null) return;
    const moved = was.order !== order;
    const id = latest.current.selectedSectionId;
    // A section added or moved is brought to the top. Any other edit leaves
    // the page where it is, unless the section edited is off screen.
    select(doc, moved);
    if (!moved && id !== null) revealSection(doc, preview.plan, id);
  }, [preview, slug, postId, typing, select]);

  // Other words chosen (or none): mark them, and leave the page where it is.
  const quoteKey = quote ? `${quote.sectionId}\u0000${quote.text}` : "";
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc || attachedTo.current !== doc.documentElement) return;
    select(doc, false);
  }, [quoteKey, select]);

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
    <div className={VIEWPORT}>
      <iframe
        ref={frameRef}
        className={FRAME}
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
        srcDoc={firstHtml}
        sandbox="allow-same-origin"
        onLoad={attach}
      />
      {onBoxText && boxTarget && boxTarget.sectionId === selectedSectionId ? (
        <TextBoxHandles
          key={`${boxTarget.sectionId}:${boxTarget.path}`}
          frame={frameRef}
          target={boxTarget}
          preview={preview}
          spec={spec}
          onBox={onBoxText}
        />
      ) : null}
      {commentBox ? (
        <CommentAnchor
          frame={frameRef}
          plan={preview.plan}
          sectionId={commentBox.sectionId}
          text={commentBox.text}
        >
          {commentBox.content}
        </CommentAnchor>
      ) : null}
    </div>
  );
}

const EDGES: BoxEdge[] = ["top", "right", "bottom", "left"];

/**
 * Drag handles on the edges of the chosen text (X.17), drawn over the frame.
 * Dragging a side changes the width, dragging the top or bottom the space
 * above or below; the panel has the same values for a person who cannot drag
 * (WCAG 2.2, 2.5.7), so the handles are for the pointer only.
 */
function TextBoxHandles({
  frame,
  target,
  preview,
  spec,
  onBox,
}: {
  frame: React.RefObject<HTMLIFrameElement | null>;
  target: { sectionId: string; path: string; element: Element };
  preview: PreviewDocument;
  spec: SiteSpec;
  onBox: (sectionId: string, path: string, patch: TextBoxPatch) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const section = spec.pages
    .flatMap((page) => page.sections)
    .find((candidate) => candidate.id === target.sectionId);

  /** The text's element now: the page may have been drawn again since it was chosen. */
  const current = (): Element | null => {
    if (target.element.isConnected) return target.element;
    const doc = frame.current?.contentDocument;
    const sectionElement =
      doc && findSectionElement(doc, preview.plan, target.sectionId);
    if (!sectionElement || !section) return null;
    return findTextElement(sectionElement, section.content, target.path);
  };

  const measure = () => {
    const element = current();
    const iframe = frame.current;
    const viewport = layer.current?.parentElement;
    if (!element || !iframe || !viewport)
      return setRect((was) => (was ? null : was));
    const inner = element.getBoundingClientRect();
    const outer = iframe.getBoundingClientRect();
    const pane = viewport.getBoundingClientRect();
    const next = {
      left: outer.left - pane.left + viewport.scrollLeft + inner.left,
      top: outer.top - pane.top + viewport.scrollTop + inner.top,
      width: inner.width,
      height: inner.height,
    };
    // The same numbers are not a change: setting them again would loop.
    setRect((was) =>
      was &&
      was.left === next.left &&
      was.top === next.top &&
      was.width === next.width &&
      was.height === next.height
        ? was
        : next,
    );
  };

  useLayoutEffect(() => {
    measure();
    const win = frame.current?.contentWindow;
    win?.addEventListener("scroll", measure);
    win?.addEventListener("resize", measure);
    return () => {
      win?.removeEventListener("scroll", measure);
      win?.removeEventListener("resize", measure);
    };
  });

  const begin = (edge: BoxEdge) => (event: React.PointerEvent) => {
    const element = current();
    if (!element || !section) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const box = section.textBoxes?.[target.path];
    const parent = element.parentElement ?? element;
    const style = parent.ownerDocument.defaultView!.getComputedStyle(parent);
    const containerPx =
      parent.getBoundingClientRect().width -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    const start = {
      x: event.clientX,
      y: event.clientY,
      startWidthPx: element.getBoundingClientRect().width,
      containerPx,
      startAbove: box?.above,
      startBelow: box?.below,
    };
    const move = (next: PointerEvent) => {
      onBox(
        target.sectionId,
        target.path,
        dragPatch({
          edge,
          dx: next.clientX - start.x,
          dy: next.clientY - start.y,
          startWidthPx: start.startWidthPx,
          containerPx: start.containerPx,
          startAbove: start.startAbove,
          startBelow: start.startBelow,
        }),
      );
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  return (
    <div ref={layer} className={BOX_LAYER} aria-hidden="true">
      {rect
        ? EDGES.map((edge) => (
            <div
              key={edge}
              data-box-handle={edge}
              title={UI.textBox.handle[edge]}
              className={cn(
                BOX_HANDLE,
                edge === "left" || edge === "right"
                  ? "cursor-ew-resize"
                  : "cursor-ns-resize",
              )}
              style={{
                left:
                  edge === "right"
                    ? rect.left + rect.width
                    : edge === "left"
                      ? rect.left
                      : rect.left + rect.width / 2,
                top:
                  edge === "bottom"
                    ? rect.top + rect.height
                    : edge === "top"
                      ? rect.top
                      : rect.top + rect.height / 2,
              }}
              onPointerDown={begin(edge)}
            />
          ))
        : null}
    </div>
  );
}
