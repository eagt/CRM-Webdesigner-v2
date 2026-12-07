/**
 * What the scraper reads from a page (P7.1). Plain data, so the AI mapping
 * (P7.3) and the tests can use it without the scraper itself.
 */

export interface ScrapedImage {
  /** Absolute address. */
  src: string;
  /** The `alt` text, or "" when the page gave none. */
  alt: string;
}

export interface ScrapedPage {
  /** The address the page was read from, after redirects. */
  url: string;
  status: number;
  title: string;
  /** The page's HTML as served (for P7.2's deeper extraction). */
  html: string;
  /** The visible text: no script, style or hidden template; one block per line. */
  text: string;
  /** Absolute http(s) addresses of the links, in page order, once each, without `#…`. */
  links: string[];
  /** The text of the links to each address of `links` (X.11: to know legal pages). */
  linkLabels?: Record<string, string[]>;
  images: ScrapedImage[];
}

export interface Scraper {
  scrape(url: string): Promise<ScrapedPage>;
}

/** Why a page could not be read. */
export type ScrapeErrorKind =
  | "invalid-url" // not an http(s) address
  | "blocked" // robots.txt does not allow it
  | "http" // the server answered with an error status
  | "not-html" // not a web page (a PDF, an image...)
  | "not-image" // not a picture we accept (P7.4: SVG, HTML, a broken file...)
  | "too-large" // over the size limit
  | "timeout" // no answer in time
  | "network" // no answer at all
  | "needs-javascript" // P7.7: nearly empty, its text is written by a script (`requireReadableText`)
  | "unsafe-address" // P7.8: a private, internal or reserved address, or a port other than 80 and 443
  | "too-many-redirects" // P7.8: more than `MAX_REDIRECTS` hops
  | "legal-page"; // X.11: a legal page, which is never opened

export class ScrapeError extends Error {
  readonly kind: ScrapeErrorKind;
  readonly url: string;
  readonly status: number | undefined;

  constructor(
    kind: ScrapeErrorKind,
    url: string,
    message: string,
    status?: number,
  ) {
    super(message);
    this.name = "ScrapeError";
    this.kind = kind;
    this.url = url;
    this.status = status;
  }
}
