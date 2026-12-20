import {
  findSectionElement,
  HEADER_ELEMENT,
  HEADER_SELECTION,
  showSelection as showEditorSelection,
} from "@/editor/preview-dom";
import { SITE_HEADER_ID } from "../review/comments-limits";
import type { PagePlan } from "@/renderer";

/**
 * What the portal does to the document inside the preview frame, kept apart
 * from the React component so it can be tested on a plain `Document`. The
 * outline of the chosen section is the editor's (`showSelection`).
 */

/** The element of a place a comment can be about: a section, or the header. */
function placeElement(
  doc: Document,
  plan: PagePlan,
  id: string,
): Element | null {
  return id === SITE_HEADER_ID
    ? doc.querySelector(HEADER_ELEMENT)
    : findSectionElement(doc, plan, id);
}

/** Outlines the chosen section, or the header (the editor's outline). */
export function showSelection(
  doc: Document,
  plan: PagePlan,
  id: string | null,
  options: { color: string; scroll: boolean },
) {
  return showEditorSelection(
    doc,
    plan,
    id === SITE_HEADER_ID ? HEADER_SELECTION : id,
    options,
  );
}

/** A numbered marker for a comment's point on a section. */
export interface Pin {
  number: number;
  sectionId: string;
  /** 0 to 1 of the section's width and height. */
  x: number;
  y: number;
  /** The words the reviewer underlined, kept underlined on the page. */
  quote?: string | null;
  /** The comment chosen in the list (or by its number): drawn larger, with a ring. */
  active?: boolean;
}

export const PIN_ATTRIBUTE = "data-portal-pin";
/** On the words of a sent comment: the number of its pin. */
export const SAVED_ATTRIBUTE = "data-portal-saved";

/**
 * The section a click landed in (or the header, which is on every page and
 * has one id), found by the order the plan drew them in
 * (the children of `<main>` are `plan.main`, the footers after it are
 * `plan.footers`). `null` for a click outside every section, or when what is
 * on the page does not match the plan.
 */
export function sectionAt(
  doc: Document,
  plan: PagePlan,
  target: Element,
): { id: string; element: Element } | null {
  const header = target.closest(HEADER_ELEMENT);
  if (header) return { id: SITE_HEADER_ID, element: header };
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
 * version), so it is hidden from assistive technology. A click on it opens
 * its comment (the preview frame listens for `PIN_ATTRIBUTE`).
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
    // Quoted words: the number sits on the first of them, so it moves with
    // them when the page reflows. Otherwise it is a share of the section.
    const words = pin.quote
      ? doc.querySelector(`[${SAVED_ATTRIBUTE}="${pin.number}"]`)
      : null;
    const element = words ?? placeElement(doc, plan, pin.sectionId);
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
    if (pin.active) marker.setAttribute("data-portal-active", "true");
    marker.textContent = String(pin.number);
    marker.style.cssText = [
      "position:absolute",
      words ? "left:0" : `left:${pin.x * 100}%`,
      words ? "top:0" : `top:${pin.y * 100}%`,
      words
        ? "transform:translate(-50%,-60%)"
        : "transform:translate(-50%,-50%)",
      "z-index:2147483647",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      `width:${pin.active ? 36 : 28}px`,
      `height:${pin.active ? 36 : 28}px`,
      "border-radius:50%",
      ...(pin.active
        ? [`box-shadow:0 0 0 4px ${background}55,0 0 0 2px ${text}`]
        : []),
      `background:${background}`,
      `color:${text}`,
      `border:2px solid ${text}`,
      "font:700 14px/1 system-ui,sans-serif",
      "cursor:pointer",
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

/** Takes the saved underlines off, leaving the words as they were. */
function clearSavedQuotes(doc: Document): void {
  // A number can sit on the words: take it off first, or it would stay as text.
  for (const old of doc.querySelectorAll(`[${PIN_ATTRIBUTE}]`)) old.remove();
  const parents = new Set<Node>();
  for (const mark of doc.querySelectorAll(`[${SAVED_ATTRIBUTE}]`)) {
    const parent = mark.parentNode;
    if (!parent) continue;
    parent.replaceChild(doc.createTextNode(mark.textContent ?? ""), mark);
    parents.add(parent);
  }
  for (const parent of parents) parent.normalize();
}

/**
 * Keeps the words of each sent comment underlined, in its section, replacing
 * any drawn before. The words are looked for as the reviewer saw them
 * (whitespace collapsed); words that are no longer there are skipped. Each
 * piece carries its pin's number, so a click on it opens the comment. Call it
 * before `drawPins`: the numbers are not part of the words.
 */
export function drawSavedQuotes(
  doc: Document,
  plan: PagePlan,
  pins: readonly Pin[],
  color: string,
): void {
  clearSavedQuotes(doc);
  const line = /^#[0-9a-f]{3,8}$/i.test(color) ? color : "#000000";
  for (const pin of pins) {
    if (!pin.quote) continue;
    const section = placeElement(doc, plan, pin.sectionId);
    if (!section) continue;
    // The section's words with whitespace collapsed, each letter remembering
    // the text node and place it came from.
    const walker = doc.createTreeWalker(section, 4 /* SHOW_TEXT */);
    const letters: { node: Text; offset: number }[] = [];
    let collapsed = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      const hidden = text.parentElement?.closest(
        `[${PIN_ATTRIBUTE}], script, style`,
      );
      if (hidden) continue;
      const value = text.data;
      for (let i = 0; i < value.length; i++) {
        if (/\s/.test(value[i])) {
          if (collapsed === "" || collapsed.endsWith(" ")) continue;
          collapsed += " ";
        } else {
          collapsed += value[i];
        }
        letters.push({ node: text, offset: i });
      }
    }
    const at = collapsed.indexOf(pin.quote);
    if (at < 0) continue;
    const spans = new Map<Text, { from: number; to: number }>();
    for (const { node, offset } of letters.slice(at, at + pin.quote.length)) {
      const span = spans.get(node);
      if (span) span.to = offset + 1;
      else spans.set(node, { from: offset, to: offset + 1 });
    }
    for (const [node, { from, to }] of spans) {
      const tail = node.splitText(to);
      void tail;
      const middle = node.splitText(from);
      const mark = doc.createElement("span");
      mark.setAttribute(SAVED_ATTRIBUTE, String(pin.number));
      mark.style.cssText = [
        "text-decoration:underline",
        `text-decoration-color:${line}`,
        `text-decoration-thickness:${pin.active ? 5 : 3}px`,
        ...(pin.active ? [`background:${line}33`] : []),
        "text-underline-offset:3px",
        "cursor:pointer",
      ].join(";");
      middle.parentNode?.replaceChild(mark, middle);
      mark.appendChild(middle);
    }
  }
}

/**
 * The place a comment is about, in the frame's page: the words it quoted, else
 * its numbered marker, else its section (or the header).
 */
export function revealTarget(
  doc: Document,
  plan: PagePlan,
  place: { number: number | null; sectionId: string | null },
): Element | null {
  if (place.number !== null) {
    const found =
      doc.querySelector(`[${SAVED_ATTRIBUTE}="${place.number}"]`) ??
      doc.querySelector(`[${PIN_ATTRIBUTE}="${place.number}"]`);
    if (found) return found;
  }
  return place.sectionId ? placeElement(doc, plan, place.sectionId) : null;
}

/**
 * Brings a place in the frame into view: the frame scrolls to put it in its
 * middle, then the CRM's own page scrolls (`page`, the window the frame sits
 * in) to put it a third of the way down the screen. The comments sit below the
 * preview, so the page has to come back up to it.
 */
export function revealPoint(
  frame: HTMLIFrameElement,
  element: Element,
  page: Window = window,
): void {
  const view = frame.contentWindow;
  if (view) {
    const box = element.getBoundingClientRect();
    const wanted = view.innerHeight / 2 - box.height / 2;
    view.scrollBy(0, box.top - wanted);
  }
  const box = element.getBoundingClientRect();
  const onScreen = frame.getBoundingClientRect().top + box.top;
  page.scrollBy(0, onScreen - page.innerHeight / 3);
}
