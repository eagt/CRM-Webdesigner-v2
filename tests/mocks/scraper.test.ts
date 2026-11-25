import { describe, expect, it } from "vitest";
import { createMockScraper, loadScraperFixture } from "./scraper";

describe("mock scraper", () => {
  const page = loadScraperFixture("bakery-home");

  it("serves a recorded page by URL and records the call", async () => {
    const scraper = createMockScraper({ [page.url]: page });
    await expect(scraper.scrape(page.url)).resolves.toEqual(page);
    expect(scraper.calls).toEqual([page.url]);
  });

  it("can simulate a blocked site", async () => {
    const scraper = createMockScraper({
      "https://blocked.example/": new Error("403 Forbidden"),
    });
    await expect(scraper.scrape("https://blocked.example/")).rejects.toThrow(
      "403",
    );
  });

  it("fails on a URL it has no fixture for", async () => {
    const scraper = createMockScraper({});
    await expect(scraper.scrape("https://other.example/")).rejects.toThrow(
      "no fixture",
    );
  });
});
