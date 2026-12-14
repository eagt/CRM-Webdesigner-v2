/**
 * Typing straight on the preview. The renderer draws a section from its
 * `content`, and sections carry no marker saying which text is which field, so
 * a clicked element is matched to the string of the content it shows (same
 * text, same place among equal texts). A text the renderer made itself, or one
 * that is shown changed, matches nothing and is edited in the panel instead.
 */

import { MULTILINE_KEYS } from "./content-form";

export type Path = readonly (string | number)[];

/** What the person has chosen to style: a text of a section, or some words of it (P3.17). */
export interface TextTarget {
  sectionId: string;
  /** The path of the text in the section's content, joined with dots. */
  path: string;
  start: number;
  end: number;
  /** The chosen words, to show in the panel. */
  text: string;
}
export interface Leaf {
  path: Path;
  value: string;
}

/** Every string in `content`, with its path, in the order of the document. */
export function stringLeaves(content: unknown, path: Path = []): Leaf[] {
  if (typeof content === "string") return [{ path, value: content }];
  if (Array.isArray(content)) {
    return content.flatMap((item, i) => stringLeaves(item, [...path, i]));
  }
  if (content && typeof content === "object") {
    return Object.entries(content).flatMap(([key, value]) =>
      stringLeaves(value, [...path, key]),
    );
  }
  return [];
}

/** A copy of `content` with the string at `path` replaced. */
export function setAtPath(
  content: unknown,
  path: Path,
  value: string,
): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (Array.isArray(content)) {
    return content.map((item, i) =>
      i === head ? setAtPath(item, rest, value) : item,
    );
  }
  const record = content as Record<string, unknown>;
  return {
    ...record,
    [head as string]: setAtPath(record[head as string], rest, value),
  };
}

const normal = (text: string | null) =>
  (text ?? "").replace(/\s+/g, " ").trim();

/**
 * The text an element shows, for matching: read by blocks (P3.20b), so two
 * paragraphs drawn as two <p> read "one. Two", like the stored "one.\n\nTwo",
 * not "one.Two" as `textContent` gives.
 */
const shownText = (element: Element) =>
  normal(readEditedText(element, "paragraphs").text);

/**
 * The text element a click landed on and the path of the content string it
 * shows, or `null`. Links and buttons are not edited here.
 */
export interface EditableText {
  element: Element;
  path: Path;
  /** The stored string at `path`. */
  value: string;
  /**
   * When the element shows one paragraph of a long text (P3.20b): where that
   * paragraph is in `value`. Only that stretch is replaced when typing ends.
   */
  paragraph?: { start: number; end: number };
}

/**
 * Where each paragraph of a long text is in the string: the stretches between
 * blank lines, trimmed (the same split as the sections' `paragraphs`).
 */
export function paragraphSpans(
  value: string,
): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  const push = (from: number, to: number) => {
    const raw = value.slice(from, to);
    const lead = raw.length - raw.trimStart().length;
    const text = raw.trim();
    if (text)
      spans.push({ start: from + lead, end: from + lead + text.length });
  };
  const blank = /\r?\n\s*\r?\n/g;
  let at = 0;
  for (let match = blank.exec(value); match; match = blank.exec(value)) {
    push(at, match.index);
    at = match.index + match[0].length;
  }
  push(at, value.length);
  return spans;
}

export function findEditableText(
  sectionElement: Element,
  clicked: Element,
  content: unknown,
  options: { links?: boolean } = {},
): EditableText | null {
  // A link or button label is edited on a double click only (`links`).
  if (!options.links && clicked.closest("a, button")) return null;
  const leaves = stringLeaves(content).filter((leaf) => normal(leaf.value));
  let element: Element | null = clicked;
  while (element && sectionElement.contains(element)) {
    const text = shownText(element);
    if (text && leaves.some((leaf) => normal(leaf.value) === text)) {
      const same = leaves.filter((leaf) => normal(leaf.value) === text);
      // Equal texts: the nth element with this text is the nth string.
      const elements = [...sectionElement.querySelectorAll("*")].filter(
        (el) =>
          (options.links || !el.closest("a, button")) &&
          shownText(el) === text &&
          // the innermost element only, not its wrappers
          ![...el.children].some((child) => shownText(child) === text),
      );
      const index = elements.indexOf(element);
      const leaf = same[index] ?? (index === -1 ? same[0] : undefined);
      return leaf ? { element, path: leaf.path, value: leaf.value } : null;
    }
    element = element.parentElement;
  }
  // P3.20b: one paragraph of a long text. A section draws the paragraphs as
  // <p> beside its heading, with no element of their own, so the whole text
  // matches nothing above; the paragraph clicked is edited on its own.
  if (clicked.closest("a, button")) return null;
  const long = leaves.filter((leaf) => textMode(leaf.path) === "paragraphs");
  for (
    let candidate: Element | null = clicked;
    candidate && sectionElement.contains(candidate);
    candidate = candidate.parentElement
  ) {
    const text = shownText(candidate);
    if (!text) continue;
    for (const leaf of long) {
      const spans = paragraphSpans(leaf.value);
      if (spans.length < 2) continue;
      const span = spans.find(
        ({ start, end }) => normal(leaf.value.slice(start, end)) === text,
      );
      if (span) {
        return {
          element: candidate,
          path: leaf.path,
          value: leaf.value,
          paragraph: span,
        };
      }
    }
  }
  return null;
}

/**
 * The element that shows the text at `path` (dotted) of a section, or `null`:
 * what a drag handle (X.17) is drawn around after the page was drawn again.
 */
export function findTextElement(
  sectionElement: Element,
  content: unknown,
  path: string,
): Element | null {
  for (const candidate of sectionElement.querySelectorAll("*")) {
    const hit = findEditableText(sectionElement, candidate, content, {
      links: true,
    });
    if (hit && hit.path.join(".") === path) return hit.element;
  }
  return null;
}

/**
 * How a text typed on the page is read back (P3.20b): a long text (a key the
 * form gives a text area) keeps its paragraphs, an address its lines, and
 * every other text is one line.
 */
export type TextMode = "single" | "lines" | "paragraphs";

export function textMode(path: Path): TextMode {
  const key = [...path]
    .reverse()
    .find((step): step is string => typeof step === "string");
  if (key === "address") return "lines";
  return key !== undefined && MULTILINE_KEYS.has(key) ? "paragraphs" : "single";
}

const BLOCKS = new Set([
  "P",
  "DIV",
  "LI",
  "UL",
  "OL",
  "BLOCKQUOTE",
  "ADDRESS",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
]);

export interface EditedText {
  /** The text as it is stored: paragraphs split by a blank line, lines by a line break. */
  text: string;
  /** A place on the page (a DOM position inside the element) as an offset into `text`. */
  offsetOf: (node: Node, offset: number) => number;
}

/**
 * The text of an element typed in on the page, read the way it is stored.
 * A paragraph drawn as a `<p>`, a `<br>` and a new line typed in all end a
 * line; empty lines are dropped. In `paragraphs` mode lines are joined by a
 * blank line (one paragraph each: the renderer splits on blank lines), in
 * `lines` mode by a line break, and in `single` mode by a space. Spaces at the
 * ends of a line go. `textContent` cannot do this: it runs paragraphs together.
 */
export function readEditedText(element: Element, mode: TextMode): EditedText {
  const separator = mode === "single" ? " " : mode === "lines" ? "\n" : "\n\n";
  let out = "";
  let pending = false;
  const marks: {
    node: Node;
    domStart: number;
    outStart: number;
    length: number;
  }[] = [];
  const starts = new Map<Node, number>();
  const ends = new Map<Node, number>();
  const nextAt = () =>
    pending && out !== "" ? out.length + separator.length : out.length;

  const lineBreak = () => {
    out = out.replace(/[ \t]+$/, "");
    pending = true;
  };
  const add = (node: Node, domStart: number, piece: string) => {
    let start = domStart;
    let text = piece;
    if (out === "" || pending) {
      const lead = text.length - text.trimStart().length;
      text = text.slice(lead);
      start += lead;
    }
    if (text === "") return;
    if (pending && out !== "") out += separator;
    pending = false;
    marks.push({
      node,
      domStart: start,
      outStart: out.length,
      length: text.length,
    });
    out += text;
  };
  const walk = (node: Node) => {
    starts.set(node, nextAt());
    if (node.nodeType === node.TEXT_NODE) {
      let at = 0;
      (node.nodeValue ?? "").split("\n").forEach((part, index) => {
        if (index > 0) lineBreak();
        add(node, at, part);
        at += part.length + 1;
      });
    } else if (node.nodeType === node.ELEMENT_NODE) {
      const tag = (node as Element).tagName;
      if (tag === "BR") {
        lineBreak();
      } else {
        const block = node !== element && BLOCKS.has(tag);
        if (block) lineBreak();
        node.childNodes.forEach((child) => walk(child));
        if (block) lineBreak();
      }
    }
    ends.set(node, out.length);
  };
  walk(element);
  const text = out.replace(/\s+$/, "");

  const offsetOf = (node: Node, offset: number): number => {
    const clamp = (value: number) => Math.min(Math.max(value, 0), text.length);
    if (node.nodeType === node.TEXT_NODE) {
      const own = marks.filter((mark) => mark.node === node);
      for (const mark of own) {
        if (offset <= mark.domStart) return clamp(mark.outStart);
        if (offset <= mark.domStart + mark.length) {
          return clamp(mark.outStart + offset - mark.domStart);
        }
      }
      const last = own[own.length - 1];
      return clamp(
        last ? last.outStart + last.length : (starts.get(node) ?? 0),
      );
    }
    const child = node.childNodes[offset];
    return clamp(
      child ? (starts.get(child) ?? 0) : (ends.get(node) ?? text.length),
    );
  };

  return { text, offsetOf };
}
