import { parse } from "parse5";
import type { ScrapedImage, ScrapedPage } from "./types";

/**
 * The title, visible text, links and pictures of an HTML page (P7.1), with
 * every address made absolute against the page (or its `<base href>`). A
 * spec-compliant parser (parse5, the one jsdom uses), so badly formed pages
 * read the way a browser reads them. Nothing is run: scripts are text to skip.
 */

export interface Node {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  content?: Node;
}

/** Elements whose content is never shown as text. */
export const HIDDEN = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "head",
  "iframe",
  "canvas",
]);

/** Elements that start a new line of text. */
const BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "header",
  "footer",
  "main",
  "nav",
  "aside",
  "li",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "br",
  "tr",
  "td",
  "th",
  "table",
  "blockquote",
  "figure",
  "figcaption",
  "address",
  "form",
  "dt",
  "dd",
]);

export const attr = (node: Node, name: string) =>
  node.attrs?.find((a) => a.name === name)?.value;

export function* walk(node: Node): Generator<Node> {
  yield node;
  for (const child of node.childNodes ?? []) yield* walk(child);
}

/** An absolute http(s) address without its `#…`, or `null`. */
export function absoluteHttp(href: string, base: string): string | null {
  try {
    const url = new URL(href.trim(), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

/** What a link says: its text, `aria-label`, `title` and its pictures' `alt`. */
function labelsOf(link: Node): string[] {
  let text = "";
  const alts: string[] = [];
  for (const node of walk(link)) {
    if (node.nodeName === "#text") text += node.value ?? "";
    else if (node.tagName === "img") alts.push(attr(node, "alt") ?? "");
  }
  return [text, attr(link, "aria-label"), attr(link, "title"), ...alts]
    .map((label) => (label ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function extractPage(
  html: string,
  url: string,
): Pick<
  ScrapedPage,
  "url" | "title" | "text" | "links" | "linkLabels" | "images"
> {
  const document = parse(html) as unknown as Node;
  const nodes = [...walk(document)];

  const baseHref = nodes.find((n) => n.tagName === "base" && attr(n, "href"));
  const base = (baseHref && absoluteHttp(attr(baseHref, "href")!, url)) ?? url;

  const titleNode = nodes.find((n) => n.tagName === "title");
  const title = (titleNode?.childNodes ?? [])
    .map((child) => child.value ?? "")
    .join("")
    .replace(/\s+/g, " ")
    .trim();

  const lines: string[] = [];
  let line = "";
  const flush = () => {
    const done = line.replace(/\s+/g, " ").trim();
    if (done) lines.push(done);
    line = "";
  };
  const text = (node: Node) => {
    if (node.nodeName === "#text") {
      line += node.value ?? "";
      return;
    }
    if (node.tagName && HIDDEN.has(node.tagName)) return;
    const block = node.tagName !== undefined && BLOCK.has(node.tagName);
    if (block) flush();
    for (const child of node.childNodes ?? []) text(child);
    if (block) flush();
  };
  text(document);
  flush();

  const links: string[] = [];
  const linkLabels: Record<string, string[]> = {};
  const images: ScrapedImage[] = [];
  for (const node of nodes) {
    if (node.tagName === "a") {
      const href = attr(node, "href");
      const absolute = href ? absoluteHttp(href, base) : null;
      if (!absolute) continue;
      if (!links.includes(absolute)) links.push(absolute);
      for (const label of labelsOf(node)) {
        (linkLabels[absolute] ??= []).push(label);
      }
    } else if (node.tagName === "img") {
      const src = attr(node, "src");
      const absolute = src ? absoluteHttp(src, base) : null;
      if (absolute && !images.some((image) => image.src === absolute)) {
        images.push({ src: absolute, alt: (attr(node, "alt") ?? "").trim() });
      }
    }
  }

  return { url, title, text: lines.join("\n"), links, linkLabels, images };
}
