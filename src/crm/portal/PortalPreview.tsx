"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SiteSpec } from "@/spec";
import { portalSlugOfHref, renderPortalDocument } from "./preview-document";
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
}: PortalPreviewProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const attachedTo = useRef<HTMLElement | null>(null);
  const preview = useMemo(
    () => renderPortalDocument(spec, slug, sectionCss),
    [spec, slug, sectionCss],
  );
  const latest = useRef({ slug: preview.slug, onOpenPage });
  useEffect(() => {
    latest.current = { slug: preview.slug, onOpenPage };
  });

  const attach = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc?.body || doc.readyState === "loading") return;
    if (doc.body.childElementCount === 0) return;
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
      const target = portalSlugOfHref(href);
      if (target !== null && target !== latest.current.slug) {
        latest.current.onOpenPage(target);
      }
    });
  }, []);

  // The frame may have loaded before React attached `onLoad`.
  useEffect(() => {
    attach();
  }, [attach]);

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
