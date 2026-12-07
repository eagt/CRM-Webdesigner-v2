/**
 * Which pages are legal pages (X.11): privacy, terms, cookies, data
 * processing and the like. The import never opens one: that text is the
 * client's own, and we neither copy nor rewrite it. English only for now.
 *
 * Decided from the address and the text of the links to it, so nothing has to
 * be requested to know. Only a WHOLE name counts ("privacy-policy", "Terms &
 * Conditions"), never a word inside one ("privacy-screens", "Why privacy
 * matters").
 */

/** Names that say a legal page wherever they are. Compared without spaces. */
const NAMES = [
  "privacy policy",
  "privacy notice",
  "privacy statement",
  "privacy and cookies",
  "privacy and cookie policy",
  "privacy and cookies policy",
  "privacy and cookies notice",
  "cookie policy",
  "cookies policy",
  "cookie notice",
  "cookie statement",
  "cookie declaration",
  "cookie settings",
  "cookie preferences",
  "terms and conditions",
  "terms conditions",
  "terms and conditions of use",
  "terms and conditions of sale",
  "terms and conditions of service",
  "terms and conditions of business",
  "terms of use",
  "terms of service",
  "terms of sale",
  "terms of business",
  "website terms",
  "website terms of use",
  "t and cs",
  "ts and cs",
  "data protection policy",
  "data protection notice",
  "data protection statement",
  "data privacy policy",
  "data privacy notice",
  "data privacy statement",
  "data processing agreement",
  "data processing addendum",
  "data processing notice",
  "data processing policy",
  "data processing statement",
  "gdpr policy",
  "gdpr notice",
  "gdpr statement",
  "disclaimer",
  "legal notice",
  "legal information",
  "legal disclaimer",
  "acceptable use policy",
  "refund policy",
  "refunds policy",
  "returns policy",
  "return policy",
  "refund and returns policy",
  "returns and refunds policy",
  "cancellation policy",
  "modern slavery statement",
  "modern slavery act statement",
  "accessibility statement",
  "eula",
  "end user licence agreement",
  "end user license agreement",
];

/**
 * Names with another meaning elsewhere (a bakery's cookies, a consultancy's
 * data protection service): they count only for a page that is not inside
 * another part of the site.
 */
const BARE_NAMES = [
  "privacy",
  "terms",
  "cookies",
  "cookie",
  "legal",
  "legals",
  "data protection",
  "data processing",
  "gdpr",
];

const compact = (words: string) => words.replace(/ /g, "");
const named = new Set(NAMES.map(compact));
const bare = new Set(BARE_NAMES.map(compact));

/** Words a link or an address often puts around the name. */
const BEFORE = /^(?:(?:read|view|see) )?(?:(?:our|the|website|site) )?/;
const AFTER = / (?:page|pdf)$/;

/** Parts of a site that hold articles, where a legal name is a post's title. */
const ARTICLES = new Set(
  "blog blogs news article articles post posts insights stories resources guides journal".split(
    " ",
  ),
);

/** Parts of a site that do not change what a bare name means. */
const NEUTRAL = new Set(
  "legal legals policies policy pages page info information about company site files documents docs downloads".split(
    " ",
  ),
);
const LANGUAGE = /^[a-z]{2}(?:-[a-z]{2})?$/;

const words = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[̀-ͯ'’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const nameOf = (text: string) =>
  compact(words(text).replace(BEFORE, "").replace(AFTER, ""));

/** The parts of a path, decoded, without a file ending or an index file. */
function segmentsOf(url: string): string[] {
  const raw = new URL(url).pathname;
  let path = raw;
  try {
    path = decodeURIComponent(raw);
  } catch {
    // Kept as written.
  }
  const segments = path
    .toLowerCase()
    .split("/")
    .map((s) => s.replace(/\.(html?|php\d?|aspx?|jsp|cfm|pdf|docx?)$/, ""))
    .filter(Boolean);
  const last = segments.at(-1);
  if (last === "index" || last === "default") segments.pop();
  return segments;
}

/** Is the page at `url`, linked to with `labels`, a legal page? */
export function isLegalPage(
  url: string,
  labels: readonly string[] = [],
): boolean {
  const segments = segmentsOf(url);
  const last = segments.pop();
  if (last === undefined) return false; // The home page.
  const inArticles = segments.some((s) => ARTICLES.has(s));
  const bareCounts = segments.every((s) => NEUTRAL.has(s) || LANGUAGE.test(s));
  const counts = (name: string) =>
    named.has(name) || (bareCounts && bare.has(name));
  // "-2" is what a site adds to a second page of the same name.
  if (!inArticles && counts(nameOf(last.replace(/-\d{1,2}$/, "")))) return true;
  return labels.some((label) => counts(nameOf(label)));
}
