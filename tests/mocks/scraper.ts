import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Stand-in for the URL scraper in tests (Playwright or Firecrawl, chosen in
 * P7.1). Serves recorded pages from tests/fixtures/scraper/ and never touches
 * the network. When the real scraper lands, move `Scraper` and `ScrapedPage`
 * to its module and have this mock import them.
 */

export interface ScrapedPage {
  url: string;
  status: number;
  title: string;
  html: string;
  text: string;
  links: string[];
  images: { src: string; alt: string }[];
}

export interface Scraper {
  scrape(url: string): Promise<ScrapedPage>;
}

export interface MockScraper extends Scraper {
  /** URLs requested, in order. */
  readonly calls: string[];
}

export function loadScraperFixture(name: string): ScrapedPage {
  const path = join(process.cwd(), "tests/fixtures/scraper", `${name}.json`);
  return JSON.parse(readFileSync(path, "utf8")) as ScrapedPage;
}

/**
 * Serves the given pages by exact URL. A value may be an Error to simulate a
 * blocked site or timeout. Any URL not listed throws, so an unplanned fetch
 * fails the test.
 */
export function createMockScraper(
  pages: Record<string, ScrapedPage | Error>,
): MockScraper {
  const calls: string[] = [];
  return {
    calls,
    async scrape(url) {
      calls.push(url);
      const page = pages[url];
      if (!page) throw new Error(`Mock scraper has no fixture for ${url}`);
      if (page instanceof Error) throw page;
      return page;
    },
  };
}
