/**
 * The words a comment is about, marked in the preview (the comments strip).
 * They are marked with the CSS Custom Highlight API, which draws over a range
 * without changing the page: the text stays as it is, so typing on the page,
 * the section search and the saved draft are not disturbed. A browser without
 * the API shows no mark (the section is still outlined).
 */

export const QUOTE_HIGHLIGHT = "editor-comment-quote";
const STYLE_ID = "editor-comment-quote-style";

/**
 * The range of `quote` inside `root`, read as the reviewer saw the words
 * (white space collapsed, the way the quote was stored). `null` when the words
 * are no longer there.
 */
export function findQuoteRange(root: Element, quote: string): Range | null {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
  const letters: { node: Text; offset: number }[] = [];
  let collapsed = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text.parentElement?.closest("script, style")) continue;
    for (let i = 0; i < text.data.length; i++) {
      if (/\s/.test(text.data[i])) {
        if (collapsed === "" || collapsed.endsWith(" ")) continue;
        collapsed += " ";
      } else {
        collapsed += text.data[i];
      }
      letters.push({ node: text, offset: i });
    }
  }
  const at = collapsed.indexOf(quote);
  if (at < 0 || quote === "") return null;
  const first = letters[at];
  const last = letters[at + quote.length - 1];
  if (!first || !last) return null;
  const range = doc.createRange();
  range.setStart(first.node, first.offset);
  range.setEnd(last.node, last.offset + 1);
  return range;
}

type HighlightWindow = {
  CSS?: {
    highlights?: { set(n: string, h: unknown): void; delete(n: string): void };
  };
  Highlight?: new (...ranges: Range[]) => unknown;
};

/**
 * Marks `range` in the frame's document, or clears the mark with `null`.
 * `color` is the editor's own colour (a hex value only is written into the
 * frame's page, which has none of the editor's tokens).
 */
export function showQuote(
  doc: Document,
  range: Range | null,
  color: string,
): void {
  const win = doc.defaultView as unknown as HighlightWindow | null;
  const registry = win?.CSS?.highlights;
  if (!registry || !win?.Highlight) return;
  if (!range) {
    registry.delete(QUOTE_HIGHLIGHT);
    return;
  }
  if (!doc.getElementById(STYLE_ID)) {
    const line = /^#[0-9a-f]{3,8}$/i.test(color) ? color : "#000000";
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `::highlight(${QUOTE_HIGHLIGHT}){background-color:${line}33;text-decoration:underline;text-decoration-color:${line};text-decoration-thickness:3px;}`;
    doc.head.appendChild(style);
  }
  registry.set(QUOTE_HIGHLIGHT, new win.Highlight(range));
}

const BLOCKS = new Set([
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "BLOCKQUOTE",
  "FIGCAPTION",
  "DT",
  "DD",
  "TD",
  "TH",
  "PRE",
  "LABEL",
  "BUTTON",
  "A",
]);

/**
 * The text block the words are in (the paragraph, heading or list item being
 * edited), found by walking up from them but never past the section. `null`
 * when the words sit straight in the section.
 */
export function blockAround(range: Range, section: Element): Element | null {
  let node: Node | null = range.commonAncestorContainer;
  while (node && node !== section) {
    if (node.nodeType === 1 && BLOCKS.has((node as Element).tagName)) {
      return node as Element;
    }
    node = node.parentNode;
  }
  return null;
}

/**
 * Where `element` is inside `section`, as the child positions to follow from
 * the section down to it. It survives the page being written again (new
 * elements in the same places), unlike the element itself.
 */
export function pathWithin(section: Element, element: Element): number[] {
  const path: number[] = [];
  let node: Element | null = element;
  while (node && node !== section) {
    const parent: Element | null = node.parentElement;
    if (!parent) return [];
    path.unshift(Array.prototype.indexOf.call(parent.children, node));
    node = parent;
  }
  return path;
}

/** The element at `path` inside `section`, or `null` when it is no longer there. */
export function followPath(section: Element, path: number[]): Element | null {
  let node: Element | null = section;
  for (const index of path) {
    node = node?.children[index] ?? null;
  }
  return node && node !== section ? node : null;
}
