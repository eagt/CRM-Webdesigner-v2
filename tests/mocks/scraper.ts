import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ScrapedPage, Scraper } from "@/scrape";

export type { ScrapedPage, Scraper };

/**
 * Stand-in for the URL scraper in tests (`src/scrape`, P7.1). Serves recorded
 * pages from tests/fixtures/scraper/ and never touches the network. The types
 * come from the scraper's own module, so the two cannot drift apart.
 */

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
