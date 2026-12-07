import { describe, expect, it } from "vitest";
import {
  crawlSite,
  createFetchScraper,
  fetchRobots,
  isLegalPage,
} from "@/scrape";
import { publicResolver, routeFetch, type FakeRoute } from "./net";

// X.11: the import never opens a legal page (privacy, terms, cookies, data
// processing and the like): that text is the client's own.

const at = (path: string) => `https://a.example${path}`;

describe("isLegalPage: by address", () => {
  it.each([
    "/privacy",
    "/privacy-policy",
    "/privacy-notice/",
    "/privacypolicy",
    "/Privacy-Policy.html",
    "/privacy-policy-2",
    "/our-privacy-policy",
    "/privacy-and-cookies-policy",
    "/legal/privacy",
    "/en/privacy",
    "/pages/terms",
    "/terms",
    "/terms-and-conditions",
    "/terms-conditions",
    "/terms-of-use",
    "/terms-of-service",
    "/terms-of-sale",
    "/website-terms",
    "/t-and-cs",
    "/cookies",
    "/cookie-policy",
    "/data-processing",
    "/data-processing-agreement",
    "/data-protection",
    "/data-protection-policy",
    "/gdpr",
    "/disclaimer",
    "/legal",
    "/legal-notice",
    "/acceptable-use-policy",
    "/refund-policy",
    "/returns-policy",
    "/cancellation-policy",
    "/modern-slavery-statement",
    "/accessibility-statement",
    "/policies/privacy-policy",
    "/files/privacy-policy.pdf",
  ])("%s is a legal page", (path) => {
    expect(isLegalPage(at(path))).toBe(true);
  });

  it.each([
    "/",
    "/about",
    "/blog/privacy-tips-for-small-shops",
    "/blog/privacy",
    "/blog/privacy-policy",
    "/news/2024/our-new-terms",
    "/privacy-fencing",
    "/privacy-screens",
    "/term-dates",
    "/school-terms",
    "/payment-terms-explained",
    "/shop/cookies",
    "/menu/cookies",
    "/cookie-dough",
    "/services/data-processing",
    "/services/data-protection",
    "/legal-services",
    "/legal/family-law",
    "/conditions-we-treat",
    "/accessibility",
    "/returns",
  ])("%s is not", (path) => {
    expect(isLegalPage(at(path))).toBe(false);
  });
});

describe("isLegalPage: by link text", () => {
  it.each([
    "Privacy",
    "Privacy Policy",
    "Read our Privacy Notice",
    "Terms & Conditions",
    "Terms",
    "T&Cs",
    "Cookies",
    "Cookie Settings",
    "Data Protection Policy",
    "Legal Notice",
    "Disclaimer",
  ])("“%s” marks a page whose address says nothing", (label) => {
    expect(isLegalPage(at("/p/4821"), [])).toBe(false);
    expect(isLegalPage(at("/info-4821"), [label])).toBe(true);
  });

  it.each([
    "Why privacy matters",
    "Term dates",
    "Our terms are simple: pay after the job",
    "Cookie recipes",
    "Legal services",
    "Read more",
    "",
  ])("“%s” does not", (label) => {
    expect(isLegalPage(at("/info-4821"), [label])).toBe(false);
  });

  it("a bare word does not count for a page inside another part of the site", () => {
    expect(isLegalPage(at("/shop/cookies"), ["Cookies"])).toBe(false);
    expect(isLegalPage(at("/blog/may-2"), ["Privacy"])).toBe(false);
  });
});

// ---------------------------------------------------------------------------

const html = (body: string): FakeRoute => ({
  type: "text/html; charset=utf-8",
  body: `<html><head><title>T</title></head><body>${body}</body></html>`,
});

function crawl(start: string, routes: Record<string, FakeRoute>) {
  const { fetch, calls } = routeFetch(routes);
  const network = { fetch, resolve: publicResolver };
  const run = crawlSite(start, {
    scraper: createFetchScraper(network),
    robots: (origin) => fetchRobots(origin, network),
  });
  const asked = () =>
    calls.map((c) => c.url).filter((url) => !url.endsWith("/robots.txt"));
  return { run, calls, asked };
}

const links = (...paths: [string, string][]) =>
  paths.map(([href, text]) => `<a href="${href}">${text}</a>`).join("");

describe("crawlSite and legal pages", () => {
  const numbered = Array.from({ length: 12 }, (_, i) => i + 1);
  const bigSite: Record<string, FakeRoute> = {
    [at("/")]: html(
      links(
        ["/privacy-policy", "Privacy"],
        ["/terms", "Terms"],
        ["/info-77", "Cookie Policy"],
        ["/files/terms.pdf", "Terms (PDF)"],
        ...numbered.map((n): [string, string] => [`/p${n}`, `Page ${n}`]),
      ),
    ),
    ...Object.fromEntries(
      numbered.map((n) => [
        at(`/p${n}`),
        html(links(["/privacy-policy#top", "Privacy"])),
      ]),
    ),
  };

  it("never requests one, and still reads 10 other pages", async () => {
    const { run, asked } = crawl(at("/"), bigSite);
    const result = await run;
    expect(result.pages.map((p) => p.url)).toEqual(
      ["/", "/p1", "/p2", "/p3", "/p4", "/p5", "/p6", "/p7", "/p8", "/p9"].map(
        at,
      ),
    );
    expect(asked()).toEqual(result.pages.map((p) => p.url));
    expect(result.stoppedBy).toBe("pages");
    expect(result.skipped).toEqual(
      ["/privacy-policy", "/terms", "/info-77", "/files/terms.pdf"].map(
        (path) => ({ url: at(path), reason: "legal" }),
      ),
    );
  });

  it("drops a waiting page when a later page's link text shows it is legal", async () => {
    const { run, asked } = crawl(at("/"), {
      [at("/")]: html(links(["/a", "A"], ["/info-5", "Read more"])),
      [at("/a")]: html(links(["/info-5", "Privacy Notice"])),
      [at("/info-5")]: html("secret"),
    });
    const result = await run;
    expect(asked()).toEqual([at("/"), at("/a")]);
    expect(result.skipped).toEqual([{ url: at("/info-5"), reason: "legal" }]);
  });

  it("knows a legal link by its aria-label or its picture's alt text", async () => {
    const { run, asked } = crawl(at("/"), {
      [at("/")]: html(
        '<a href="/i1" aria-label="Privacy Policy"><span></span></a>' +
          '<a href="/i2"><img src="/c.png" alt="Cookie Policy"></a>',
      ),
    });
    await run;
    expect(asked()).toEqual([at("/")]);
  });

  it("does not follow a redirect onto a legal page", async () => {
    const { run, asked } = crawl(at("/"), {
      [at("/")]: html(links(["/go/1", "More"])),
      [at("/go/1")]: { status: 301, location: "/privacy-policy" },
      [at("/privacy-policy")]: html("secret"),
    });
    const result = await run;
    expect(asked()).toEqual([at("/"), at("/go/1")]);
    expect(result.pages).toHaveLength(1);
    expect(result.skipped).toEqual([{ url: at("/go/1"), reason: "legal" }]);
  });

  it("refuses a start address that is a legal page, asking the site for nothing", async () => {
    const { run, calls } = crawl(at("/privacy-policy"), bigSite);
    await expect(run).rejects.toMatchObject({ kind: "legal-page" });
    expect(calls).toHaveLength(0);
  });
});
