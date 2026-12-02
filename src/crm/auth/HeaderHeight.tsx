"use client";

import { useEffect } from "react";

/**
 * Keeps `--crm-header-height` on the page equal to the account header's
 * height (it wraps on narrow screens), so other sticky parts, such as the
 * editor's side columns, sit below the sticky header instead of under it.
 * It also sets the page's scroll padding to that height, so a focused or
 * scrolled-to element is never hidden under the header (WCAG 2.4.11).
 * Renders nothing; it reads the header that follows it.
 */
export function HeaderHeight() {
  useEffect(() => {
    const header = document.querySelector("body header");
    if (!header) return;
    const root = document.documentElement;
    const set = () => {
      const height = `${header.getBoundingClientRect().height}px`;
      root.style.setProperty("--crm-header-height", height);
      root.style.scrollPaddingTop = height;
    };
    set();
    // Where there is no ResizeObserver (old browsers, jsdom) it is measured once.
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    observer?.observe(header);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--crm-header-height");
      root.style.scrollPaddingTop = "";
    };
  }, []);
  return null;
}
