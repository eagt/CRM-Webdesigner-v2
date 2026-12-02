/**
 * Typing straight on the preview. The renderer draws a section from its
 * `content`, and sections carry no marker saying which text is which field, so
 * a clicked element is matched to the string of the content it shows (same
 * text, same place among equal texts). A text the renderer made itself, or one
 * that is shown changed, matches nothing and is edited in the panel instead.
 */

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
 * The text element a click landed on and the path of the content string it
 * shows, or `null`. Links and buttons are not edited here.
 */
export function findEditableText(
  sectionElement: Element,
  clicked: Element,
  content: unknown,
  options: { links?: boolean } = {},
): { element: Element; path: Path } | null {
  // A link or button label is edited on a double click only (`links`).
  if (!options.links && clicked.closest("a, button")) return null;
  const leaves = stringLeaves(content).filter((leaf) => normal(leaf.value));
  let element: Element | null = clicked;
  while (element && sectionElement.contains(element)) {
    const text = normal(element.textContent);
    if (text && leaves.some((leaf) => normal(leaf.value) === text)) {
      const same = leaves.filter((leaf) => normal(leaf.value) === text);
      // Equal texts: the nth element with this text is the nth string.
      const elements = [...sectionElement.querySelectorAll("*")].filter(
        (el) =>
          (options.links || !el.closest("a, button")) &&
          normal(el.textContent) === text &&
          // the innermost element only, not its wrappers
          ![...el.children].some((child) => normal(child.textContent) === text),
      );
      const index = elements.indexOf(element);
      const leaf = same[index] ?? (index === -1 ? same[0] : undefined);
      return leaf ? { element, path: leaf.path } : null;
    }
    element = element.parentElement;
  }
  return null;
}
