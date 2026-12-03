import { guardedFetch, type NetworkOptions } from "./guard";
import { parse } from "parse5";
import { absoluteHttp, attr, HIDDEN, walk, type Node } from "./parse";
import type { ScrapedImage, ScrapedPage } from "./types";

/**
 * What a site is made of (P7.2), from the pages read in P7.1: each page's
 * blocks of content (split at its headings), the navigation, the logo, and the
 * colours and fonts its CSS uses. Pure, except `fetchStylesheets`, which reads
 * a few linked stylesheets through the `fetch` it is given. The mapping to a
 * spec is P7.3; choosing among the colours and fonts is P7.5.
 */

export interface ExtractedLink {
  label: string;
  href: string;
}

export interface ExtractedBlock {
  /** 1 to 3 for a heading's block; 0 for what comes before the first heading. */
  level: number;
  heading: string;
  paragraphs: string[];
  images: ScrapedImage[];
  links: ExtractedLink[];
}

/** Contact details the page itself gives, anywhere on it (header and footer too). */
export interface ExtractedContact {
  /** From `mailto:` links: the address only, lower case. */
  emails: string[];
  /** From `tel:` links, as written (digits, spaces and + ( ) - . only). */
  phones: string[];
  /** The text of each `<address>`, one line per line. */
  addresses: string[];
}

export interface ExtractedPage {
  url: string;
  title: string;
  description: string;
  /** `<html lang>`, or "" when the page does not say. */
  language: string;
  blocks: ExtractedBlock[];
  /** The lines of the footer. */
  footer: string[];
  /** P7.3: the mapping takes contact details from here, never from the model. */
  contact: ExtractedContact;
}

export interface ColourUse {
  hex: string;
  count: number;
}

export interface ExtractedColours {
  /** `theme-color` of the first page that has one. */
  themeColor?: string;
  background: ColourUse[];
  text: ColourUse[];
  /** Borders, outlines, fills and custom properties. */
  accent: ColourUse[];
}

export interface ExtractedFont {
  family: string;
  count: number;
  /** Loaded from Google Fonts by the site. */
  googleFonts: boolean;
}

export interface SiteExtract {
  pages: ExtractedPage[];
  navigation: ExtractedLink[];
  logo: ScrapedImage | null;
  colours: ExtractedColours;
  fonts: ExtractedFont[];
}

const doc = (html: string) => parse(html) as unknown as Node;
const tag = (node: Node) => node.tagName ?? "";

/** The visible text inside a node, on one line. */
function textOf(node: Node): string {
  let out = "";
  const visit = (n: Node) => {
    if (n.nodeName === "#text") out += n.value ?? "";
    else if (!HIDDEN.has(tag(n))) {
      if (tag(n) === "br") out += " ";
      for (const child of n.childNodes ?? []) visit(child);
    }
  };
  visit(node);
  return out.replace(/\s+/g, " ").trim();
}

const HEADING = /^h[1-3]$/;
/** Elements whose text is one paragraph. */
const PARAGRAPH = new Set([
  "p",
  "li",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "figcaption",
  "dd",
  "dt",
  "address",
  "td",
  "th",
]);
/** Elements that end a run of loose text. */
const BLOCK = new Set([
  "div",
  "section",
  "article",
  "main",
  "ul",
  "ol",
  "table",
  "tr",
  "form",
  "figure",
  "body",
]);
/** Parts of a page that are not its content. */
const CHROME = new Set(["header", "nav", "footer"]);

function metaContent(root: Node, name: string): string {
  for (const node of walk(root)) {
    if (tag(node) === "meta" && attr(node, "name")?.toLowerCase() === name) {
      return (attr(node, "content") ?? "").trim();
    }
  }
  return "";
}

function baseOf(root: Node, url: string): string {
  for (const node of walk(root)) {
    if (tag(node) === "base" && attr(node, "href")) {
      return absoluteHttp(attr(node, "href")!, url) ?? url;
    }
  }
  return url;
}

function linkOf(node: Node, base: string): ExtractedLink | null {
  const href = attr(node, "href");
  const absolute = href ? absoluteHttp(href, base) : null;
  if (!absolute) return null;
  let label = textOf(node);
  if (!label) {
    const img = [...walk(node)].find((n) => tag(n) === "img");
    label = img ? (attr(img, "alt") ?? "").trim() : "";
  }
  return label ? { label, href: absolute } : null;
}

function imageOf(node: Node, base: string): ScrapedImage | null {
  const src = attr(node, "src");
  const absolute = src ? absoluteHttp(src, base) : null;
  return absolute
    ? { src: absolute, alt: (attr(node, "alt") ?? "").trim() }
    : null;
}

export function extractStructure(page: ScrapedPage): ExtractedPage {
  const root = doc(page.html);
  const base = baseOf(root, page.url);
  const titleNode = [...walk(root)].find((n) => tag(n) === "title");
  const blocks: ExtractedBlock[] = [];
  let current: ExtractedBlock = {
    level: 0,
    heading: "",
    paragraphs: [],
    images: [],
    links: [],
  };
  let loose = "";
  const flush = () => {
    const text = loose.replace(/\s+/g, " ").trim();
    if (text) current.paragraphs.push(text);
    loose = "";
  };
  const start = (level: number, heading: string) => {
    flush();
    if (
      current.heading ||
      current.paragraphs.length ||
      current.images.length ||
      current.links.length
    ) {
      blocks.push(current);
    }
    current = { level, heading, paragraphs: [], images: [], links: [] };
  };
  const collect = (node: Node) => {
    for (const inner of walk(node)) {
      if (tag(inner) === "img") {
        const image = imageOf(inner, base);
        if (image) current.images.push(image);
      } else if (tag(inner) === "a") {
        const link = linkOf(inner, base);
        if (link) current.links.push(link);
      }
    }
  };
  const visit = (node: Node) => {
    const name = tag(node);
    if (node.nodeName === "#text") {
      loose += node.value ?? "";
      return;
    }
    if (HIDDEN.has(name) || CHROME.has(name)) return;
    if (HEADING.test(name)) {
      start(Number(name[1]), textOf(node));
      return;
    }
    if (PARAGRAPH.has(name)) {
      flush();
      const text = textOf(node);
      if (text) current.paragraphs.push(text);
      collect(node);
      return;
    }
    if (name === "img") {
      const image = imageOf(node, base);
      if (image) current.images.push(image);
      return;
    }
    if (name === "a") {
      flush();
      const link = linkOf(node, base);
      if (link) current.links.push(link);
      for (const inner of walk(node)) {
        if (tag(inner) === "img") {
          const image = imageOf(inner, base);
          if (image) current.images.push(image);
        }
      }
      return;
    }
    const block = BLOCK.has(name);
    if (block) flush();
    for (const child of node.childNodes ?? []) visit(child);
    if (block) flush();
  };
  const body = [...walk(root)].find((n) => tag(n) === "body");
  if (body) visit(body);
  start(0, "");

  const footer: string[] = [];
  for (const node of walk(root)) {
    if (tag(node) !== "footer") continue;
    const lines = [...walk(node)]
      .filter((n) => PARAGRAPH.has(tag(n)))
      .map(textOf)
      .filter(Boolean);
    footer.push(...(lines.length ? lines : [textOf(node)].filter(Boolean)));
  }

  const html = [...walk(root)].find((n) => tag(n) === "html");
  return {
    url: page.url,
    title: titleNode ? textOf(titleNode) : page.title,
    description: metaContent(root, "description"),
    language: (html && attr(html, "lang")?.trim()) || "",
    blocks,
    footer,
    contact: contactOf(root),
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The same rule as the contact section's `phone` in the spec. */
const PHONE = /^\+?[0-9 ().-]{5,25}$/;

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** A node's text with its line breaks (`<br>` and block elements) kept. */
function linesOf(node: Node): string {
  let out = "";
  const visit = (n: Node) => {
    if (n.nodeName === "#text") out += n.value ?? "";
    else if (!HIDDEN.has(tag(n))) {
      const breaks = tag(n) === "br" || BLOCK.has(tag(n)) || tag(n) === "p";
      if (breaks) out += "\n";
      for (const child of n.childNodes ?? []) visit(child);
      if (breaks) out += "\n";
    }
  };
  visit(node);
  return out
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function contactOf(root: Node): ExtractedContact {
  const contact: ExtractedContact = { emails: [], phones: [], addresses: [] };
  const add = (list: string[], value: string) => {
    if (value && !list.includes(value)) list.push(value);
  };
  for (const node of walk(root)) {
    if (tag(node) === "address") add(contact.addresses, linesOf(node));
    if (tag(node) !== "a") continue;
    const href = attr(node, "href")?.trim() ?? "";
    const scheme = href.slice(0, href.indexOf(":") + 1).toLowerCase();
    const rest = decoded(href.slice(scheme.length).split("?")[0] ?? "").trim();
    if (scheme === "mailto:" && EMAIL.test(rest)) {
      add(contact.emails, rest.toLowerCase());
    } else if (scheme === "tel:" && PHONE.test(rest)) {
      add(contact.phones, rest.replace(/\s+/g, " "));
    }
  }
  return contact;
}

/** The first page's menu: its `<nav>` (else `<header>`) links on the same site. */
function navigationOf(page: ScrapedPage): ExtractedLink[] {
  const root = doc(page.html);
  const base = baseOf(root, page.url);
  const nodes = [...walk(root)];
  const holder =
    nodes.find((n) => tag(n) === "nav") ??
    nodes.find((n) => tag(n) === "header");
  if (!holder) return [];
  const origin = new URL(page.url).origin;
  const links: ExtractedLink[] = [];
  for (const node of walk(holder)) {
    if (tag(node) !== "a") continue;
    const link = linkOf(node, base);
    if (!link || new URL(link.href).origin !== origin) continue;
    if (!links.some((known) => known.href === link.href)) links.push(link);
  }
  return links;
}

/** A picture in the header whose address, alt text, class or id says "logo". */
function logoOf(page: ScrapedPage): ScrapedImage | null {
  const root = doc(page.html);
  const base = baseOf(root, page.url);
  for (const holder of walk(root)) {
    if (tag(holder) !== "header" && tag(holder) !== "nav") continue;
    for (const node of walk(holder)) {
      if (tag(node) !== "img") continue;
      const hint = ["src", "alt", "class", "id"]
        .map((name) => attr(node, name) ?? "")
        .join(" ");
      if (/logo/i.test(hint)) return imageOf(node, base);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// CSS: colours and fonts
// ---------------------------------------------------------------------------

/** The CSS a page carries itself: `<style>` blocks and `style` attributes. */
function inlineCss(html: string): string[] {
  const out: string[] = [];
  for (const node of walk(doc(html))) {
    if (tag(node) === "style") {
      out.push((node.childNodes ?? []).map((c) => c.value ?? "").join(""));
    } else {
      const style = attr(node, "style");
      if (style) out.push(`x{${style}}`);
    }
  }
  return out;
}

function* declarations(css: string): Generator<[string, string]> {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const pattern = /([-\w]+)\s*:\s*([^;{}]+)/g;
  for (let m = pattern.exec(clean); m; m = pattern.exec(clean)) {
    yield [m[1]!.toLowerCase(), m[2]!.trim()];
  }
}

const NAMED: Record<string, string> = { white: "#ffffff", black: "#000000" };

const hex2 = (n: number) =>
  Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");

/** Every opaque-enough colour in a CSS value, as `#rrggbb`. */
export function coloursIn(value: string): string[] {
  const found: string[] = [];
  const pattern =
    /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b|rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)|\b(white|black)\b/gi;
  for (let m = pattern.exec(value); m; m = pattern.exec(value)) {
    if (m[1]) {
      let h = m[1].toLowerCase();
      if (h.length <= 4) h = [...h].map((c) => c + c).join("");
      if (h.length === 8) {
        if (parseInt(h.slice(6), 16) / 255 < 0.5) continue;
        h = h.slice(0, 6);
      }
      found.push(`#${h}`);
    } else if (m[2]) {
      const alpha = m[5]
        ? m[5].endsWith("%")
          ? parseFloat(m[5]) / 100
          : parseFloat(m[5])
        : 1;
      if (alpha < 0.5) continue;
      found.push(`#${hex2(+m[2])}${hex2(+m[3]!)}${hex2(+m[4]!)}`);
    } else if (m[6]) {
      found.push(NAMED[m[6].toLowerCase()]!);
    }
  }
  return found;
}

type Role = "background" | "text" | "accent";

function roleOf(property: string): Role | null {
  if (property === "background" || property === "background-color") {
    return "background";
  }
  if (property === "color") return "text";
  if (
    property.startsWith("--") ||
    /^(border|outline)(-|$)|^(fill|stroke|box-shadow|text-decoration-color|caret-color|accent-color)$/.test(
      property,
    )
  ) {
    return "accent";
  }
  return null;
}

function ranked(counts: Map<string, number>): ColourUse[] {
  return [...counts.entries()]
    .map(([hex, count], order) => ({ hex, count, order }))
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .map(({ hex, count }) => ({ hex, count }));
}

export function extractColours(
  pagesHtml: readonly string[],
  stylesheets: readonly string[],
): ExtractedColours {
  const counts: Record<Role, Map<string, number>> = {
    background: new Map(),
    text: new Map(),
    accent: new Map(),
  };
  const sources = [...pagesHtml.flatMap(inlineCss), ...stylesheets];
  for (const css of sources) {
    for (const [property, value] of declarations(css)) {
      const role = roleOf(property);
      if (!role) continue;
      for (const hex of coloursIn(value)) {
        counts[role].set(hex, (counts[role].get(hex) ?? 0) + 1);
      }
    }
  }
  let themeColor: string | undefined;
  for (const html of pagesHtml) {
    const value = metaContent(doc(html), "theme-color");
    const [hex] = value ? coloursIn(value) : [];
    if (hex) {
      themeColor = hex;
      break;
    }
  }
  return {
    ...(themeColor ? { themeColor } : {}),
    background: ranked(counts.background),
    text: ranked(counts.text),
    accent: ranked(counts.accent),
  };
}

const GENERIC = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "math",
  "emoji",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "-apple-system",
  "blinkmacsystemfont",
  "inherit",
  "initial",
  "unset",
  "revert",
]);
const ICON_FONT = /icon|awesome|material symbols|glyph/i;

function familyOf(value: string): string | null {
  const first = value
    .split(",")[0]!
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .trim();
  if (!first || first.startsWith("var(") || GENERIC.has(first.toLowerCase())) {
    return null;
  }
  return ICON_FONT.test(first) ? null : first;
}

function googleFamilies(html: string): string[] {
  const out: string[] = [];
  for (const node of walk(doc(html))) {
    if (tag(node) !== "link") continue;
    const href = attr(node, "href") ?? "";
    if (!/^https?:\/\/fonts\.googleapis\.com\//.test(href)) continue;
    for (const family of new URL(href).searchParams.getAll("family")) {
      for (const part of family.split("|")) {
        const name = part.split(":")[0]!.replace(/\+/g, " ").trim();
        if (name) out.push(name);
      }
    }
  }
  return out;
}

export function extractFonts(
  pagesHtml: readonly string[],
  stylesheets: readonly string[],
): ExtractedFont[] {
  const fonts = new Map<string, ExtractedFont>();
  const add = (family: string, google: boolean) => {
    const known = fonts.get(family.toLowerCase());
    if (known) {
      known.count += 1;
      known.googleFonts ||= google;
    } else {
      fonts.set(family.toLowerCase(), {
        family,
        count: 1,
        googleFonts: google,
      });
    }
  };
  for (const css of [...pagesHtml.flatMap(inlineCss), ...stylesheets]) {
    for (const [property, value] of declarations(css)) {
      if (property !== "font-family") continue;
      const family = familyOf(value);
      if (family) add(family, false);
    }
  }
  for (const html of pagesHtml) {
    for (const family of googleFamilies(html)) add(family, true);
  }
  return [...fonts.values()]
    .map((font, order) => ({ font, order }))
    .sort((a, b) => b.font.count - a.font.count || a.order - b.order)
    .map(({ font }) => font);
}

export interface StylesheetOptions extends NetworkOptions {
  maxFiles?: number;
  maxBytes?: number;
  timeoutMs?: number;
}

/**
 * The text of a page's linked stylesheets (`<link rel="stylesheet">`), for
 * its colours and fonts: at most `maxFiles` (5), each at most `maxBytes`
 * (500 kB), in page order. Google's font CSS is skipped (the family is in its
 * address). A file that fails or is not CSS is left out, and so is one at,
 * or redirecting to, a private address (`guardedFetch`, P7.8).
 */
export async function fetchStylesheets(
  page: ScrapedPage,
  options: StylesheetOptions = {},
): Promise<string[]> {
  const fetchImpl = guardedFetch({
    fetch: options.fetch,
    resolve: options.resolve,
  });
  const maxFiles = options.maxFiles ?? 5;
  const maxBytes = options.maxBytes ?? 500_000;
  const root = doc(page.html);
  const base = baseOf(root, page.url);
  const addresses: string[] = [];
  for (const node of walk(root)) {
    if (tag(node) !== "link") continue;
    const rel = (attr(node, "rel") ?? "").toLowerCase().split(/\s+/);
    if (!rel.includes("stylesheet")) continue;
    const href = absoluteHttp(attr(node, "href") ?? "", base);
    if (!href || /^https?:\/\/fonts\.googleapis\.com\//.test(href)) continue;
    if (!addresses.includes(href)) addresses.push(href);
  }
  const out: string[] = [];
  for (const address of addresses.slice(0, maxFiles)) {
    try {
      const response = await fetchImpl(address, {
        signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
      });
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || (type && !/text\/css/i.test(type))) continue;
      const text = await response.text();
      if (text.length <= maxBytes) out.push(text);
    } catch {
      // Skipped: a stylesheet is a source of colours, not required.
    }
  }
  return out;
}

/** Everything P7.3 and P7.5 need from the pages read, and the stylesheets fetched for them. */
export function extractSite(
  pages: readonly ScrapedPage[],
  stylesheets: readonly string[],
): SiteExtract {
  const html = pages.map((page) => page.html);
  const first = pages[0];
  return {
    pages: pages.map(extractStructure),
    navigation: first ? navigationOf(first) : [],
    logo: first ? logoOf(first) : null,
    colours: extractColours(html, stylesheets),
    fonts: extractFonts(html, stylesheets),
  };
}
