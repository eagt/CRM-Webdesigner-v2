"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SiteSpec } from "@/spec";
import { MAIN_ID } from "@/renderer/SitePage";
import { normaliseQuote, linkAction, type ReviewMode } from "./review-modes";
import { renderPortalDocument } from "./preview-document";
import {
  clearUnderlines,
  drawPins,
  drawSavedQuotes,
  PIN_ATTRIBUTE,
  SAVED_ATTRIBUTE,
  drawUnderlines,
  namedTarget,
  pointWithin,
  revealPoint,
  revealTarget,
  sectionAt,
  showSelection,
  type Pin,
} from "./preview-dom";
import { PORTAL } from "./strings";

/** Where something happened, in the frame's own window: for placing a box beside it. */
export interface Anchor {
  x: number;
  y: number;
}

export interface PortalPreviewProps {
  spec: SiteSpec;
  /** The page shown, by slug (`""` is the home page). */
  slug: string;
  pageTitle: string;
  /** The text of the section stylesheets (read on the server). */
  sectionCss: readonly string[];
  /** A link to another page of the site was followed inside the preview. */
  onOpenPage: (slug: string) => void;
  /**
   * Check UI (X.25 Part B, the default): a click is a comment, so it does what
   * the site would not; Check Functionality: links work and nothing is a
   * comment. Without a comment handler (`onSelectSection`) a click in Check UI
   * does nothing.
   */
  mode?: ReviewMode;
  /**
   * Mark Up on (Check UI, tablet and up): dragging over words underlines them
   * and asks for a comment on those words (`onQuote`).
   */
  markup?: boolean;
  /**
   * Turn clicking a section into choosing it (P6.2). `what` names the link,
   * button or picture that was clicked (X.25 Part B), absent for a section.
   */
  onSelectSection?: (
    sectionId: string,
    point: { x: number; y: number },
    what?: string,
    anchor?: Anchor,
  ) => void;
  /** Words underlined with Mark Up: the section they are in, a point on it, the words. */
  onQuote?: (
    sectionId: string,
    point: { x: number; y: number },
    quote: string,
    anchor?: Anchor,
  ) => void;
  /** A press inside the preview (a new click or drag begins): put away what was offered. */
  onPress?: () => void;
  /** A form's Send was pressed in Check Functionality: nothing is sent. */
  onFormSent?: () => void;
  /** Mark Up: the words dragged over were too long to quote (more than the limit). */
  onQuoteRefused?: (reason: "long") => void;
  /** A numbered marker, or the words of a sent comment, was clicked: open that comment. */
  onOpenPin?: (number: number) => void;
  /**
   * Words are being quoted (Mark Up): their line stays until this turns false,
   * which is when the quote is removed, cancelled or sent.
   */
  quoting?: boolean;
  /** The chosen section, drawn with an outline. */
  selectedSectionId?: string | null;
  /** Numbered markers for the comments that point at a place on this page. */
  pins?: readonly Pin[];
  /**
   * "Show on the Page": bring this place into view (the quoted words, else the
   * marker, else the section). A new `key` asks again, even for the same place.
   */
  reveal?: Reveal | null;
}

export interface Reveal {
  key: number;
  number: number | null;
  sectionId: string | null;
}

/** The CRM's own colours, read from its tokens (the frame's page has none of them). */
function crmColors() {
  const style = getComputedStyle(document.documentElement);
  return {
    color: style.getPropertyValue("--crm-color-primary").trim(),
    onColor: style.getPropertyValue("--crm-color-on-primary").trim(),
  };
}

/** Tablet and up (X.25 Part B): the same width as the CSS breakpoint. */
const TABLET_UP = "(min-width: 48rem)";

const NO_DRAG = "data-portal-nodrag";

/**
 * Mark Up on: links and pictures are not dragged away, so a drag that starts
 * on the words of a link (the site name, the menu) selects them like any
 * other words. Only elements without their own `draggable` are touched, and
 * they are put back when Mark Up goes off.
 */
function applyMarkupStyle(doc: Document, on: boolean): void {
  doc.getElementById("portal-markup-style")?.remove();
  for (const el of doc.querySelectorAll(`[${NO_DRAG}]`)) {
    el.removeAttribute("draggable");
    el.removeAttribute(NO_DRAG);
  }
  if (!on) return;
  // The browser also needs the words of a link to be selectable by name.
  if (doc.head) {
    const style = doc.createElement("style");
    style.id = "portal-markup-style";
    style.textContent =
      "a, img { user-select: text; -webkit-user-select: text; }";
    doc.head.appendChild(style);
  }
  for (const el of doc.querySelectorAll(
    "a:not([draggable]), img:not([draggable])",
  )) {
    el.setAttribute("draggable", "false");
    el.setAttribute(NO_DRAG, "");
  }
}

const elementOf = (node: Node): Element | null =>
  node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);

/**
 * A read-only preview of one page of a site, drawn by the real renderer in a
 * frame. The frame is `sandbox="allow-same-origin"`: no script of the page can
 * run, and the portal decides what a click does (see `mode`). Nothing is sent
 * from a form, and a link to another website opens in a new tab.
 */
export function PortalPreview({
  spec,
  slug,
  pageTitle,
  sectionCss,
  onOpenPage,
  mode = "ui",
  markup = false,
  onSelectSection,
  onQuote,
  onPress,
  onFormSent,
  onQuoteRefused,
  onOpenPin,
  quoting = false,
  selectedSectionId = null,
  pins = [],
  reveal = null,
}: PortalPreviewProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const attachedTo = useRef<HTMLElement | null>(null);
  /** A reveal asked for before the frame had drawn the page (a page change). */
  const pendingReveal = useRef<Reveal | null>(null);
  /** Set by a Mark Up selection, so the click the browser sends after it is ignored. */
  const quoteJustMade = useRef(false);
  const preview = useMemo(
    () => renderPortalDocument(spec, slug, sectionCss),
    [spec, slug, sectionCss],
  );
  const latest = useRef({
    slug: preview.slug,
    plan: preview.plan,
    mode,
    markup,
    onOpenPage,
    onSelectSection,
    onQuote,
    onPress,
    onFormSent,
    onQuoteRefused,
    onOpenPin,
    selectedSectionId,
    pins,
  });
  useEffect(() => {
    latest.current = {
      slug: preview.slug,
      plan: preview.plan,
      mode,
      markup,
      onOpenPage,
      onSelectSection,
      onQuote,
      onPress,
      onFormSent,
      onQuoteRefused,
      onOpenPin,
      selectedSectionId,
      pins,
    };
  });

  /** Outline and markers, drawn again whenever the page or the comments change. */
  const decorate = useCallback((doc: Document, scroll: boolean) => {
    const { plan, selectedSectionId: id, pins: marks } = latest.current;
    const colors = crmColors();
    showSelection(doc, plan, id, { color: colors.color, scroll });
    drawSavedQuotes(doc, plan, marks, colors.color);
    drawPins(doc, plan, marks, colors);
  }, []);

  const runReveal = useCallback((ask: Reveal, last = false) => {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc || attachedTo.current !== doc.documentElement) {
      pendingReveal.current = ask;
      return;
    }
    const element = revealTarget(doc, latest.current.plan, ask);
    // Not on this page (yet): the frame is about to show the page it is on.
    pendingReveal.current = element || last ? null : ask;
    if (element) revealPoint(frame, element);
  }, []);

  const attach = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc?.body || doc.readyState === "loading") return;
    if (doc.body.childElementCount === 0) return;
    const root = doc.documentElement;
    if (attachedTo.current === root) return;
    attachedTo.current = root;

    root.addEventListener("mousedown", () => {
      quoteJustMade.current = false;
      latest.current.onPress?.();
    });

    root.addEventListener("mouseup", (event) => {
      const {
        plan,
        mode: current,
        markup: marking,
        onQuote: quote,
      } = latest.current;
      if (current !== "ui" || !marking || !quote) return;
      if (!window.matchMedia(TABLET_UP).matches) return;
      const selection = doc.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        return;
      }
      // A drag is never a click: the click the browser sends after it is ignored.
      quoteJustMade.current = true;
      const range = selection.getRangeAt(0);
      const start = elementOf(range.startContainer);
      const end = elementOf(range.endContainer);
      const first = start ? sectionAt(doc, plan, start) : null;
      const last = end ? sectionAt(doc, plan, end) : null;
      // Words in one section: a comment is about one place.
      if (!first || !last || first.id !== last.id) return;
      const words = normaliseQuote(range.toString());
      if (!words.ok) {
        if (words.reason === "long") latest.current.onQuoteRefused?.("long");
        return;
      }
      const boxes = [...range.getClientRects()];
      const shown = boxes.length > 0 ? boxes : [range.getBoundingClientRect()];
      const point = pointWithin(first.element, shown[0].left, shown[0].top);
      drawUnderlines(doc, shown, crmColors().color);
      selection.removeAllRanges();
      const lastBox = shown[shown.length - 1];
      quote(first.id, point, words.text, {
        x: lastBox.left + lastBox.width,
        y: lastBox.top + lastBox.height,
      });
      event.stopPropagation();
    });

    root.addEventListener("submit", (event) => {
      // Nothing is sent from a preview: the form's own action never runs.
      event.preventDefault();
      if (latest.current.mode === "function") latest.current.onFormSent?.();
    });

    root.addEventListener("click", (event) => {
      if (quoteJustMade.current) {
        quoteJustMade.current = false;
        event.preventDefault();
        return;
      }
      const {
        mode: current,
        plan,
        slug: here,
        onSelectSection: choose,
      } = latest.current;
      const clicked = event.target as Element | null;
      // A marker, or the underlined words of a sent comment: open that comment.
      const marked = clicked?.closest?.(
        `[${PIN_ATTRIBUTE}], [${SAVED_ATTRIBUTE}]`,
      );
      if (marked) {
        event.preventDefault();
        const number = Number(
          marked.getAttribute(PIN_ATTRIBUTE) ??
            marked.getAttribute(SAVED_ATTRIBUTE),
        );
        if (Number.isInteger(number)) latest.current.onOpenPin?.(number);
        return;
      }
      const link = clicked?.closest?.("a");

      if (current === "function") {
        // The sandbox has no allow-forms, so the browser stops a form before
        // it fires "submit": the click on its Send button is answered here.
        const send = clicked?.closest?.(
          "button:not([type]), button[type=submit], input[type=submit], input[type=image]",
        );
        if (send?.closest("form")) {
          event.preventDefault();
          latest.current.onFormSent?.();
          return;
        }
        if (!link) return;
        const action = linkAction(link.getAttribute("href"));
        // A link on the same page is left to the browser (it moves there).
        if (action.kind === "anchor") return;
        event.preventDefault();
        if (action.kind === "page") {
          if (action.slug !== here) latest.current.onOpenPage(action.slug);
        } else if (action.kind === "external") {
          // Opened by the CRM's own window: the frame is sandboxed without popups, so
          // a link opened from inside it would be blocked.
          window.open(action.href, "_blank", "noopener,noreferrer");
        }
        return;
      }

      // The skip link is for keyboard users: it still moves to the content.
      if (link?.getAttribute("href") === `#${MAIN_ID}`) return;
      // Check UI: nothing the site would do happens; a click is a comment.
      event.preventDefault();
      if (!choose || !clicked) return;
      const hit = sectionAt(doc, plan, clicked);
      if (!hit) return;
      const mouse = event as MouseEvent;
      choose(
        hit.id,
        pointWithin(hit.element, mouse.clientX, mouse.clientY),
        namedTarget(clicked) ?? undefined,
        { x: mouse.clientX, y: mouse.clientY },
      );
    });

    applyMarkupStyle(
      doc,
      latest.current.mode === "ui" && latest.current.markup,
    );
    decorate(doc, false);
    if (pendingReveal.current) runReveal(pendingReveal.current, true);
  }, [decorate, runReveal]);

  // The frame may have loaded before React attached `onLoad`.
  useEffect(() => {
    attach();
  }, [attach]);

  // A new choice or new comments: draw them again, and bring a chosen section into view.
  const pinKey = JSON.stringify(pins);
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (doc && attachedTo.current === doc.documentElement) {
      decorate(doc, selectedSectionId !== null);
    }
  }, [selectedSectionId, pinKey, decorate]);

  // "Show on the Page": after the outline and markers are drawn, go to the place.
  useEffect(() => {
    if (reveal) runReveal(reveal);
    // Only a new ask counts, not a new object with the same key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.key, runReveal]);

  // Mark Up on: a link or picture is not dragged away, so a drag over the
  // words of a link (the site name, the menu) selects them like any other.
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (doc && attachedTo.current === doc.documentElement) {
      applyMarkupStyle(doc, mode === "ui" && markup);
    }
  }, [markup, mode]);

  // The quote was removed, cancelled or sent: its line goes too.
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (!quoting && doc && attachedTo.current === doc.documentElement) {
      clearUnderlines(doc);
    }
  }, [quoting]);

  // Switching mode takes away what Mark Up drew.
  useEffect(() => {
    const doc = frameRef.current?.contentDocument;
    if (doc && attachedTo.current === doc.documentElement) {
      clearUnderlines(doc);
    }
  }, [mode]);

  return (
    <iframe
      ref={frameRef}
      className="block h-[var(--crm-preview-height)] w-full rounded-lg border border-border bg-card lg:h-[var(--crm-preview-height-wide)]"
      title={PORTAL.previewFrame(pageTitle)}
      srcDoc={preview.html}
      sandbox="allow-same-origin"
      onLoad={attach}
    />
  );
}
