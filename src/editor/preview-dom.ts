import type { PagePlan } from "@/renderer";
import { PREVIEW_BASE } from "./preview-document";

/**
 * What the editor does to the document inside the preview frame, kept apart
 * from the React component so it can be tested on a plain `Document`.
 */

/** The slug of the page a preview link points at, or `null` for any other link. */
export function pageSlugOfHref(href: string | null): string | null {
  if (href === null) return null;
  const path = href.split(/[?#]/, 1)[0];
  if (path === PREVIEW_BASE || path === `${PREVIEW_BASE}/`) return "";
  if (!path.startsWith(`${PREVIEW_BASE}/`)) return null;
  return path.slice(PREVIEW_BASE.length + 1).replace(/\/+$/, "");
}

/**
 * The footers: a `<footer>` straight in the body, or the wrapper of a footer
 * that has its own look (P3.16). Only footers sit in the body outside `<main>`.
 */
/**
 * The sections in `<main>`: its children, or, on a one-page site, the children
 * of each group.
 */
const mainSections = (doc: Document, plan: PagePlan) =>
  doc.querySelectorAll(
    plan.groups ? "main > [data-page-group] > *" : "main > *",
  );

const FOOTERS = "body > footer, body > [data-section-style]";

/** The header's place in a selection: not a section id (ids hold no colon). */
export const HEADER_SELECTION = "header:site";
export const HEADER_ELEMENT = "body > header.site-header";

/**
 * The element a section was drawn as. Sections carry no marker of their own,
 * so this uses the order the plan drew them in: the children of `<main>` are
 * `plan.main`, the footers after it are `plan.footers`. When what is on the
 * page does not match the plan (it has changed since), nothing is found,
 * rather than the wrong element.
 */
export function findSectionElement(
  doc: Document,
  plan: PagePlan,
  sectionId: string,
): Element | null {
  if (sectionId === HEADER_SELECTION) return doc.querySelector(HEADER_ELEMENT);
  const inMain = mainSections(doc, plan);
  const footers = doc.querySelectorAll(FOOTERS);
  if (
    inMain.length !== plan.main.length ||
    footers.length !== plan.footers.length
  ) {
    return null;
  }
  const mainIndex = plan.main.findIndex((section) => section.id === sectionId);
  if (mainIndex >= 0) return inMain[mainIndex];
  const footerIndex = plan.footers.findIndex(
    (section) => section.id === sectionId,
  );
  return footerIndex >= 0 ? footers[footerIndex] : null;
}

/**
 * The section a click landed in: the id of the section whose element contains
 * `element`, or `null` for anything outside the sections (the header, the skip
 * link, the page itself) and when the page no longer matches the plan (a stale
 * match would select the wrong section).
 */
export function sectionIdOf(
  doc: Document,
  plan: PagePlan,
  element: Element | null,
): string | null {
  if (!element) return null;
  const inMain = [...mainSections(doc, plan)];
  const footers = [...doc.querySelectorAll(FOOTERS)];
  if (
    inMain.length !== plan.main.length ||
    footers.length !== plan.footers.length
  ) {
    return null;
  }
  const hit = (list: Element[]) => list.findIndex((el) => el.contains(element));
  const mainIndex = hit(inMain);
  if (mainIndex >= 0) return plan.main[mainIndex]?.id ?? null;
  const footerIndex = hit(footers);
  return footerIndex >= 0 ? (plan.footers[footerIndex]?.id ?? null) : null;
}

const SELECTED_ATTRIBUTE = "data-editor-selected";
const STYLE_ID = "editor-selection-style";

/**
 * Marks the selected section in the preview with an outline, and scrolls it
 * into view when asked. `color` comes from the editor's own tokens (the
 * preview document has none of them), so the outline is never a value of the
 * site's. Returns whether the section was found.
 */
export function showSelection(
  doc: Document,
  plan: PagePlan,
  sectionId: string | null,
  options: { color: string; scroll: boolean },
): boolean {
  for (const old of doc.querySelectorAll(`[${SELECTED_ATTRIBUTE}]`)) {
    old.removeAttribute(SELECTED_ATTRIBUTE);
  }
  if (sectionId === null) return false;
  const element = findSectionElement(doc, plan, sectionId);
  if (!element) return false;

  let style = doc.getElementById(STYLE_ID);
  if (!style) {
    style = doc.createElement("style");
    style.id = STYLE_ID;
    doc.head.appendChild(style);
  }
  // Only a hex colour is written into the stylesheet; anything else (an empty
  // token read, a value that is not ours) falls back to the text colour.
  const color = /^#[0-9a-f]{3,8}$/i.test(options.color)
    ? options.color
    : "currentColor";
  style.textContent = `[${SELECTED_ATTRIBUTE}] { outline: 4px solid ${color}; outline-offset: -4px; }`;
  element.setAttribute(SELECTED_ATTRIBUTE, "");
  if (options.scroll) element.scrollIntoView({ block: "start" });
  return true;
}

/** Elements that must be made afresh: changing their parts does not reload them. */
const REPLACE_WHOLE = new Set(["VIDEO", "AUDIO", "PICTURE", "IFRAME"]);

function copyAttributes(from: Element, to: Element) {
  for (const { name } of [...to.attributes]) {
    if (!from.hasAttribute(name)) to.removeAttribute(name);
  }
  for (const { name, value } of [...from.attributes]) {
    if (to.getAttribute(name) !== value) to.setAttribute(name, value);
  }
}

function patchChildren(current: Node, next: Node, doc: Document) {
  [...next.childNodes].forEach((wanted, index) => {
    const have = current.childNodes[index];
    if (!have) {
      current.appendChild(doc.importNode(wanted, true));
    } else if (have.isEqualNode(wanted)) {
      return;
    } else if (
      have.nodeName !== wanted.nodeName ||
      REPLACE_WHOLE.has(have.nodeName)
    ) {
      current.replaceChild(doc.importNode(wanted, true), have);
    } else if (have.nodeType === have.ELEMENT_NODE) {
      copyAttributes(wanted as Element, have as Element);
      patchChildren(have, wanted, doc);
    } else {
      have.nodeValue = wanted.nodeValue;
    }
  });
  while (current.childNodes.length > next.childNodes.length) {
    current.removeChild(current.lastChild!);
  }
}

/**
 * Changes the loaded preview into `html` in place, leaving what is the same
 * untouched, so the page does not move, flash or lose its pictures. The
 * document and its root element stay, with the listeners on them.
 */
export function patchDocument(doc: Document, html: string) {
  const next = new DOMParser().parseFromString(html, "text/html");
  copyAttributes(next.documentElement, doc.documentElement);
  copyAttributes(next.head, doc.head);
  patchChildren(doc.head, next.head, doc);
  copyAttributes(next.body, doc.body);
  patchChildren(doc.body, next.body, doc);
}

/**
 * Scrolls the preview to a section only when none of it is on screen. Only the
 * frame moves: `scrollIntoView` would move the editor's own page too.
 */
export function revealSection(
  doc: Document,
  plan: PagePlan,
  sectionId: string,
) {
  const element = findSectionElement(doc, plan, sectionId);
  const view = doc.defaultView;
  if (!element || !view) return;
  const { top, bottom } = element.getBoundingClientRect();
  if (bottom <= 0 || top >= view.innerHeight) view.scrollBy(0, top);
}
