import { migrateSpec, type SiteSpec } from "@/spec";
import { groupId, pageSlugs } from "@/renderer";
import { csvCell } from "./blog";
import { DATA_FOLDER } from "./spec-json";
import type { ExportFile } from "./static-site";

/** Every redirect of the export is permanent (301: kept by search engines). */
export const REDIRECT_STATUS = 301;

/** Netlify's file (Cloudflare Pages reads the same format), in the site folder. */
export const NETLIFY_REDIRECTS_PATH = "_redirects";

/** Vercel's project file, in the site folder. */
export const VERCEL_JSON_PATH = "vercel.json";

/** Apache's per-folder file (mod_rewrite), in the site folder. */
export const HTACCESS_PATH = ".htaccess";

/** The generic map (`from`, `to`, `status`), for any other host or tool. */
export const REDIRECTS_CSV_PATH = `${DATA_FOLDER}/redirects.csv`;

/** One redirect of the export: an old path, as a browser sends it, to its new address. */
export interface RedirectRule {
  from: string;
  to: string;
}

/** The redirect files: `site` goes in the site folder, `data` at the package root. */
export interface RedirectFiles {
  site: ExportFile[];
  data: ExportFile[];
}

const HEX = /^[0-9A-Fa-f]{2}$/;

/**
 * A path as a browser sends it: RFC 3986 path characters stay, an existing
 * `%HH` stays, everything else is UTF-8 percent-encoded (non-ASCII, space,
 * `"<>[]\^`{|}`, a lone `%`, and `?` and `#` unless `keep` names them).
 */
function encodePath(path: string, keep = ""): string {
  // One match is an existing `%HH` or one code point (`u`: a whole emoji).
  return path.replace(/%[0-9A-Fa-f]{2}|[\s\S]/gu, (c) => {
    if (c.length === 3 || PATH_CHAR.test(c) || keep.includes(c)) return c;
    let out = "";
    for (const byte of new TextEncoder().encode(c))
      out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    return out;
  });
}

/** RFC 3986 `pchar` and `/`, less `%` (unreserved, sub-delims, `:`, `@`). */
const PATH_CHAR = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/]$/;

const isUrl = (to: string) => /^https?:\/\//i.test(to);

/** A path without its trailing slash (`/` stays `/`). */
const bare = (path: string) =>
  path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;

/** The other slash form of a path: `/a` and `/a/`; the home page has none. */
const slashForm = (path: string): string | null =>
  path === "/" ? null : path.endsWith("/") ? path.slice(0, -1) : `${path}/`;

/**
 * The redirects of the export, in order: the spec's (stored order), then, on
 * a one-page site, each page's own path to its group. A one-page site writes
 * only `index.html`, so a target that is a page (`/about`, `/about/`) becomes
 * its group (`/#about`); the home page stays `/`, and a target with a query or
 * group of its own is kept. A later rule for a path already redirected (in
 * either slash form) is dropped, the spec's winning over a page's line, and so
 * is a rule that only adds or removes a slash (a loop on every host).
 */
export function redirectRules(input: unknown): RedirectRule[] {
  const spec: SiteSpec = migrateSpec(input);
  const onePage = spec.meta.layout === "single";
  const pages = new Set(pageSlugs(spec).filter((slug) => slug !== ""));
  const target = (to: string): string => {
    if (isUrl(to)) return new URL(to).href;
    const slug = bare(to).slice(1);
    if (onePage && !/[?#]/.test(to) && pages.has(slug))
      return `/#${groupId(slug)}`;
    return encodePath(to, "?#");
  };

  const rules: RedirectRule[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string) => {
    const key = bare(from);
    if (seen.has(key)) return;
    if (!isUrl(to) && key === bare(to.split(/[?#]/)[0]!)) return;
    seen.add(key);
    rules.push({ from, to });
  };
  for (const r of spec.redirects) add(encodePath(r.from), target(r.to));
  if (onePage)
    for (const slug of pages) add(`/${encodePath(slug)}`, `/#${groupId(slug)}`);
  return rules;
}

/** Netlify: `*` (a splat) and `:` (a placeholder) have no escape, so they are encoded. */
const netlifyPath = (path: string) =>
  path.replace(/:/g, "%3A").replace(/\*/g, "%2A");

/** Vercel's `source` is path-to-regexp: its special characters get a backslash. */
const vercelSource = (path: string) => path.replace(/[:*+()]/g, "\\$&");

/** Apache matches the decoded path: each `%HH` is the byte `\xHH`, other regex characters escaped. */
function htaccessPattern(from: string): string {
  const path = bare(from).slice(1);
  let out = "";
  for (let i = 0; i < path.length; i++) {
    const hex = path.slice(i + 1, i + 3);
    if (path[i] === "%" && HEX.test(hex)) {
      out += `\\x${hex.toUpperCase()}`;
      i += 2;
    } else out += path[i]!.replace(/[.^$*+?()[\]{}|\\]/, "\\$&");
  }
  return path === "" ? "^$" : `^${out}/?$`;
}

/** In a substitution, `$` and `%` start back-references: escape them. */
const htaccessTarget = (to: string) => to.replace(/[$%]/g, "\\$&");

/** Both slash forms of each rule, for hosts that compare the path as it is. */
function bothForms(rules: RedirectRule[]): RedirectRule[] {
  return rules.flatMap((rule) => {
    const other = slashForm(rule.from);
    return other ? [rule, { from: other, to: rule.to }] : [rule];
  });
}

/**
 * The redirect files of the export (P9.5), pure and deterministic: `_redirects`
 * (Netlify, Cloudflare Pages), `vercel.json` and `.htaccess` (Apache) in the
 * site folder, where hosts read them, and `data/redirects.csv` for anything
 * else. Status 301. Nothing is written when there is no rule.
 */
export function exportRedirectFiles(input: unknown): RedirectFiles {
  const rules = redirectRules(input);
  if (rules.length === 0) return { site: [], data: [] };

  // Netlify matches both slash forms itself (and a rule cannot add or remove one).
  const netlify = rules
    .map((r) => {
      const to = isUrl(r.to) ? r.to : netlifyPath(r.to);
      return `${netlifyPath(r.from)} ${to} ${REDIRECT_STATUS}\n`;
    })
    .join("");

  // `statusCode`, because Vercel's `permanent: true` is 308.
  const vercel = {
    redirects: bothForms(rules).map((r) => ({
      source: vercelSource(r.from),
      destination: isUrl(r.to) ? r.to : r.to.replace(/:/g, "%3A"),
      statusCode: REDIRECT_STATUS,
    })),
  };

  // NE keeps `#` and `%` as written; IfModule keeps the site up without mod_rewrite.
  const htaccess = [
    "<IfModule mod_rewrite.c>",
    "RewriteEngine On",
    ...rules.map(
      (r) =>
        `RewriteRule ${htaccessPattern(r.from)} ${htaccessTarget(r.to)} [R=${REDIRECT_STATUS},L,NE]`,
    ),
    "</IfModule>",
    "",
  ].join("\n");

  const csv = [
    ["from", "to", "status"],
    ...bothForms(rules).map((r) => [r.from, r.to, String(REDIRECT_STATUS)]),
  ]
    .map((row) => `${row.map(csvCell).join(",")}\r\n`)
    .join("");

  return {
    site: [
      { path: NETLIFY_REDIRECTS_PATH, contents: netlify },
      {
        path: VERCEL_JSON_PATH,
        contents: `${JSON.stringify(vercel, null, 2)}\n`,
      },
      { path: HTACCESS_PATH, contents: htaccess },
    ],
    data: [{ path: REDIRECTS_CSV_PATH, contents: csv }],
  };
}
