import { MAX_QUOTE_LENGTH } from "../review/comments-limits";
import { portalSlugOfHref } from "./preview-document";

/**
 * The two review modes of the preview (X.25 Part B), as plain rules. The
 * preview frame turns a click into one of these; the screen decides what to
 * show. Nothing here touches the DOM, so it is tested on its own.
 *
 * - Check UI: no click does what the site would do; a click is a comment.
 * - Check Functionality: links go where they go in the preview; no comment.
 */

export type ReviewMode = "ui" | "function";

export const REVIEW_MODES: readonly ReviewMode[] = ["ui", "function"];

/** What a click on a link does in Check Functionality. */
export type LinkAction =
  | { kind: "anchor" }
  | { kind: "page"; slug: string }
  | { kind: "external"; href: string }
  | { kind: "none" };

/**
 * A link inside the preview: a section on the same page is left to the
 * browser, a page of the site is shown in the preview, a web address opens
 * in a new tab, and anything else (a relative address outside the preview, a
 * script address, no address at all) does nothing.
 */
export function linkAction(href: string | null): LinkAction {
  if (!href) return { kind: "none" };
  if (href.startsWith("#")) return { kind: "anchor" };
  const slug = portalSlugOfHref(href);
  if (slug !== null) return { kind: "page", slug };
  try {
    const url = new URL(href);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return { kind: "external", href: url.href };
    }
  } catch {
    // Not an absolute address: nothing to open.
  }
  return { kind: "none" };
}

export type QuoteResult =
  { ok: true; text: string } | { ok: false; reason: "empty" | "long" };

/**
 * The words a reviewer underlined, tidied for storing: whitespace collapsed
 * and trimmed. Refused when nothing is left, or when there are more than the
 * database keeps. The length is counted in UTF-16 units, which is never fewer
 * than the characters the database counts, so a text that passes here fits.
 */
export function normaliseQuote(raw: string): QuoteResult {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text === "") return { ok: false, reason: "empty" };
  if (text.length > MAX_QUOTE_LENGTH) return { ok: false, reason: "long" };
  return { ok: true, text };
}

export { MAX_QUOTE_LENGTH };
