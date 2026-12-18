import { findSectionElement, showSelection } from "@/editor/preview-dom";
import type { PagePlan } from "@/renderer";

/**
 * What the portal does to the document inside the preview frame, kept apart
 * from the React component so it can be tested on a plain `Document`. The
 * outline of the chosen section is the editor's (`showSelection`).
 */
export { showSelection };

/** A numbered marker for a comment's point on a section. */
export interface Pin {
  number: number;
  sectionId: string;
  /** 0 to 1 of the section's width and height. */
  x: number;
  y: number;
}

const PIN_ATTRIBUTE = "data-portal-pin";

/**
 * The section a click landed in, found by the order the plan drew them in
 * (the children of `<main>` are `plan.main`, the footers after it are
 * `plan.footers`). `null` for a click outside every section, or when what is
 * on the page does not match the plan.
 */
export function sectionAt(
  doc: Document,
  plan: PagePlan,
  target: Element,
): { id: string; element: Element } | null {
  const inMain = [...doc.querySelectorAll("main > *")];
  const footers = [...doc.querySelectorAll("body > footer")];
  if (
    inMain.length !== plan.main.length ||
    footers.length !== plan.footers.length
  ) {
    return null;
  }
  const element = target.closest("main > *, body > footer");
  if (!element) return null;
  const mainIndex = inMain.indexOf(element);
  if (mainIndex >= 0) return { id: plan.main[mainIndex].id, element };
  const footerIndex = footers.indexOf(element);
  if (footerIndex >= 0) return { id: plan.footers[footerIndex].id, element };
  return null;
}

/** Where a click was inside a section, 0 to 1 of its width and height. */
export function pointWithin(
  element: Element,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const box = element.getBoundingClientRect();
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const x = box.width > 0 ? (clientX - box.left) / box.width : 0;
  const y = box.height > 0 ? (clientY - box.top) / box.height : 0;
  return {
    x: Math.round(clamp(x) * 10_000) / 10_000,
    y: Math.round(clamp(y) * 10_000) / 10_000,
  };
}

/**
 * Draws the numbered markers, replacing any drawn before. A marker is
 * decoration for people who point (the comment list is the accessible
 * version), so it is hidden from assistive technology and takes no clicks.
 * `color` and `onColor` come from the CRM's own tokens (the preview document
 * has none of them): only hex colours are written into a style.
 */
export function drawPins(
  doc: Document,
  plan: PagePlan,
  pins: readonly Pin[],
  colors: { color: string; onColor: string },
): void {
  for (const old of doc.querySelectorAll(`[${PIN_ATTRIBUTE}]`)) old.remove();
  const hex = (value: string, fallback: string) =>
    /^#[0-9a-f]{3,8}$/i.test(value) ? value : fallback;
  const background = hex(colors.color, "#000000");
  const text = hex(colors.onColor, "#ffffff");
  for (const pin of pins) {
    const element = findSectionElement(doc, plan, pin.sectionId);
    if (
      !element ||
      !(element instanceof (doc.defaultView?.HTMLElement ?? HTMLElement))
    ) {
      continue;
    }
    if (doc.defaultView?.getComputedStyle(element).position === "static") {
      element.style.position = "relative";
    }
    const marker = doc.createElement("span");
    marker.setAttribute(PIN_ATTRIBUTE, String(pin.number));
    marker.setAttribute("aria-hidden", "true");
    marker.textContent = String(pin.number);
    marker.style.cssText = [
      "position:absolute",
      `left:${pin.x * 100}%`,
      `top:${pin.y * 100}%`,
      "transform:translate(-50%,-50%)",
      "z-index:2147483647",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "width:28px",
      "height:28px",
      "border-radius:50%",
      `background:${background}`,
      `color:${text}`,
      `border:2px solid ${text}`,
      "font:700 14px/1 system-ui,sans-serif",
      "pointer-events:none",
    ].join(";");
    element.appendChild(marker);
  }
}

/**
 * What a click is named after in the comment box (X.25 Part B): a link or a
 * button by its words (or its label when it has none), a picture by its alt
 * text. `null` for anything else, so the section's own name is used instead.
 */
export function namedTarget(element: Element): string | null {
  const control = element.closest(
    "a, button, input[type='submit'], input[type='button']",
  );
  if (control) {
    const isLink = control.tagName === "A";
    const words =
      control instanceof HTMLInputElement
        ? control.value
        : (control.textContent ?? "");
    const label =
      (words.replace(/\s+/g, " ").trim() ||
        control.getAttribute("aria-label")?.trim()) ??
      "";
    const kind = isLink ? "Link" : "Button";
    return label ? `${kind} “${label}”` : kind;
  }
  const picture = element.closest("img");
  if (picture) {
    const alt = picture.getAttribute("alt")?.replace(/\s+/g, " ").trim();
    return alt ? `Picture “${alt}”` : "Picture";
  }
  return null;
}

export const UNDERLINE_ATTRIBUTE = "data-portal-underline";

/**
 * Draws a line under each box of the quoted words (the boxes of the selection,
 * or the whole selection's box when the browser gives none). Lines are
 * decoration: hidden from assistive technology, and they take no clicks.
 */
export function drawUnderlines(
  doc: Document,
  boxes: readonly Pick<DOMRect, "left" | "top" | "width" | "height">[],
  color: string,
): void {
  clearUnderlines(doc);
  const win = doc.defaultView;
  if (!win) return;
  const line = /^#[0-9a-f]{3,8}$/i.test(color) ? color : "#000000";
  for (const box of boxes) {
    const mark = doc.createElement("span");
    mark.setAttribute(UNDERLINE_ATTRIBUTE, "");
    mark.setAttribute("aria-hidden", "true");
    mark.style.cssText = [
      "position:absolute",
      `left:${box.left + win.scrollX}px`,
      `top:${box.top + box.height + win.scrollY - 3}px`,
      `width:${box.width}px`,
      "height:3px",
      `background:${line}`,
      "pointer-events:none",
    ].join(";");
    doc.body.appendChild(mark);
  }
}

/** Removes the lines drawn by `drawUnderlines`. */
export function clearUnderlines(doc: Document): void {
  for (const old of doc.querySelectorAll(`[${UNDERLINE_ATTRIBUTE}]`)) {
    old.remove();
  }
}
