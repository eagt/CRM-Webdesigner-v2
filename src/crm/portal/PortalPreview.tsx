"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SiteSpec } from "@/spec";
import { portalSlugOfHref, renderPortalDocument } from "./preview-document";
import {
  drawPins,
  pointWithin,
  sectionAt,
  showSelection,
  type Pin,
} from "./preview-dom";
import { PORTAL } from "./strings";
import styles from "./portal.module.css";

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
   * Turn clicking a section into choosing it (P6.2). Without it the preview
   * only shows, and a click on a section does nothing.
   */
  onSelectSection?: (
    sectionId: string,
    point: { x: number; y: number },
  ) => void;
  /** The chosen section, drawn with an outline. */
  selectedSectionId?: string | null;
  /** Numbered markers for the comments that point at a place on this page. */
  pins?: readonly Pin[];
}

/** The CRM's own colours, read from its tokens (the frame's page has none of them). */
function crmColors() {
  const style = getComputedStyle(document.documentElement);
  return {
    color: style.getPropertyValue("--crm-color-primary").trim(),
    onColor: style.getPropertyValue("--crm-color-on-primary").trim(),
  };
}

/**
 * A read-only preview of one page of a site, drawn by the real renderer in a
 * frame. The frame is `sandbox="allow-same-origin"`: no script of the page can
 * run, no form can be sent and no link can leave. Following a link to another
 * page of the site asks `onOpenPage`; any other link does nothing.
 */
export function PortalPreview({
  spec,
  slug,
  pageTitle,
  sectionCss,
  onOpenPage,
  onSelectSection,
  selectedSectionId = null,
  pins = [],
}: PortalPreviewProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const attachedTo = useRef<HTMLElement | null>(null);
  const preview = useMemo(
    () => renderPortalDocument(spec, slug, sectionCss),
    [spec, slug, sectionCss],
  );
  const latest = useRef({
    slug: preview.slug,
    plan: preview.plan,
    onOpenPage,
    onSelectSection,
    selectedSectionId,
    pins,
  });
  useEffect(() => {
    latest.current = {
      slug: preview.slug,
      plan: preview.plan,
      onOpenPage,
      onSelectSection,
      selectedSectionId,
      pins,
    };
  });

  /** Outline and markers, drawn again whenever the page or the comments change. */
  const decorate = useCallback((doc: Document, scroll: boolean) => {
    const { plan, selectedSectionId: id, pins: marks } = latest.current;
    const colors = crmColors();
    showSelection(doc, plan, id, { color: colors.color, scroll });
    drawPins(doc, plan, marks, colors);
  }, []);

  const attach = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc?.body || doc.readyState === "loading") return;
    if (doc.body.childElementCount === 0) return;
    const root = doc.documentElement;
    if (attachedTo.current === root) return;
    attachedTo.current = root;
    root.addEventListener("click", (event) => {
      const clicked = event.target as Element | null;
      const link = clicked?.closest?.("a");
      if (!link) {
        const choose = latest.current.onSelectSection;
        const mouse = event as MouseEvent;
        const hit =
          choose && clicked
            ? sectionAt(doc, latest.current.plan, clicked)
            : null;
        if (choose && hit) {
          choose(
            hit.id,
            pointWithin(hit.element, mouse.clientX, mouse.clientY),
          );
        }
        return;
      }
      const href = link.getAttribute("href");
      // A link inside the same page (the skip link) works as usual.
      if (href?.startsWith("#")) return;
      event.preventDefault();
      const target = portalSlugOfHref(href);
      if (target !== null && target !== latest.current.slug) {
        latest.current.onOpenPage(target);
      }
    });
    decorate(doc, false);
  }, [decorate]);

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

  return (
    <iframe
      ref={frameRef}
      className={styles.frame}
      title={PORTAL.previewFrame(pageTitle)}
      srcDoc={preview.html}
      sandbox="allow-same-origin"
      onLoad={attach}
    />
  );
}
