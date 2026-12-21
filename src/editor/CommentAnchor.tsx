"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { PreviewDocument } from "./preview-document";
import {
  blockAround,
  findQuoteRange,
  followPath,
  pathWithin,
} from "./comment-highlight";
import { findSectionElement } from "./preview-dom";
import styles from "./editor.module.css";

/** Room kept between the box and the edge of the pane, and below the text. */
const EDGE = 8;
const GAP = 10;
/** Room needed under the words for the box to be seen when it opens. */
const BOX_ROOM = 160;

/**
 * Holds the comment box on the preview, just below the last highlighted line.
 * If the words are removed, it follows their former paragraph. With no words,
 * it sits under the top of
 * the section. It follows the page when the frame scrolls, is resized or the
 * text changes height, stays inside the pane's width, and has a small arrow
 * pointing up at the text. A comment about the whole site sits at the top of
 * the pane.
 */
export function CommentAnchor({
  frame,
  plan,
  sectionId,
  text,
  children,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  plan: PreviewDocument["plan"];
  sectionId: string | null;
  text: string | null;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{
    left: number;
    top: number;
    arrow: number;
  } | null>(null);

  // Where the paragraph with the words was, while they could still be found.
  // When the person edits or deletes the words, the box stays under that
  // paragraph instead of jumping to the top of the section over the text.
  const memory = useRef<{ key: string; path: number[] } | null>(null);
  const key = `${sectionId}|${text}`;
  /** Whether the box has been placed once (read by the frame loop, so not state). */
  const placed = useRef(false);

  const measure = () => {
    const iframe = frame.current;
    const holder = box.current;
    const viewport = holder?.parentElement;
    if (!iframe || !holder || !viewport) return;
    const pane = viewport.getBoundingClientRect();
    const outer = iframe.getBoundingClientRect();
    const doc = iframe.contentDocument;
    const section =
      doc && sectionId ? findSectionElement(doc, plan, sectionId) : null;
    const range = section && text ? findQuoteRange(section, text) : null;
    let block = range && section ? blockAround(range, section) : null;
    if (block && section) {
      memory.current = { key, path: pathWithin(section, block) };
    } else if (!range && text && section) {
      // The words cannot be found now: use the paragraph they were in.
      const remembered =
        memory.current?.key === key ? memory.current.path : null;
      block = remembered ? followPath(section, remembered) : null;
      // The paragraph is gone too: keep the box where it was.
      if (!block && placed.current) return;
    }
    // A paragraph can span the whole preview width. Anchor to the final
    // highlighted line, not to the paragraph's left edge or bottom.
    const quoteRects = range?.getClientRects?.();
    const quoteRect = quoteRects?.length
      ? quoteRects[quoteRects.length - 1]
      : null;
    const target = quoteRect ?? block ?? section;
    const box_ = target
      ? "getBoundingClientRect" in target
        ? target.getBoundingClientRect()
        : target
      : null;
    const width = holder.offsetWidth;
    const room = viewport.clientWidth - width - EDGE;
    let left = EDGE;
    let top = EDGE;
    let arrow = 24;
    if (box_) {
      const wanted = outer.left - pane.left + viewport.scrollLeft + box_.left;
      left = Math.max(EDGE, Math.min(wanted, room + viewport.scrollLeft));
      // Below the highlighted line, or below the remembered block; for a
      // whole section, under its first lines.
      const below =
        block || range ? box_.bottom : box_.top + Math.min(box_.height, 96);
      top = outer.top - pane.top + viewport.scrollTop + below + GAP;
      arrow = Math.max(12, Math.min(wanted + 24 - left, width - 24));
    }
    placed.current = true;
    setPlace((was) =>
      was && was.left === left && was.top === top && was.arrow === arrow
        ? was
        : { left, top, arrow },
    );
  };

  // When the box opens, bring the words into view if the page is scrolled
  // somewhere else, so the box (under them) is not out of sight.
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    const win = frame.current?.contentWindow;
    const section =
      doc && sectionId ? findSectionElement(doc, plan, sectionId) : null;
    const range = section && text ? findQuoteRange(section, text) : null;
    const target = (range && section && blockAround(range, section)) || section;
    if (!target || !win) return;
    const { top, bottom } = target.getBoundingClientRect();
    if (top < 0 || bottom + BOX_ROOM > win.innerHeight) {
      target.scrollIntoView?.({ block: "center" });
    }
    // Only when another comment opens, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionId, text]);

  useLayoutEffect(() => {
    measure();
    const win = frame.current?.contentWindow;
    win?.addEventListener("scroll", measure);
    win?.addEventListener("resize", measure);
    // The text grows or shrinks as it is edited: the box follows its bottom edge.
    const doc = frame.current?.contentDocument;
    const watcher =
      doc?.body && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    if (doc?.body) watcher?.observe(doc.body);
    // The page can move the words without a scroll or a resize (a picture or a
    // font loads, an edit re-wraps the text, the frame is rewritten), so the
    // box also looks again on every frame while it is open.
    let frameId = 0;
    const follow = () => {
      measure();
      frameId = requestAnimationFrame(follow);
    };
    frameId = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(frameId);
      win?.removeEventListener("scroll", measure);
      win?.removeEventListener("resize", measure);
      watcher?.disconnect();
    };
  });

  return (
    <div
      ref={box}
      className={styles.commentAnchor}
      data-anchored={place !== null || undefined}
      style={
        place
          ? ({
              left: `${place.left}px`,
              top: `${place.top}px`,
              "--arrow-left": `${place.arrow}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      {children}
    </div>
  );
}
