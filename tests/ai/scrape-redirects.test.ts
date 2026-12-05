import { describe, expect, it } from "vitest";
import {
  oldSitePath,
  planScrapedSite,
  scrapedRedirects,
  type ScrapePlan,
} from "@/ai";
import {
  crawlSite,
  createFetchScraper,
  extractSite,
  fetchRobots,
  type SiteExtract,
} from "@/scrape";
import { siteSpecSchema, type Redirect } from "@/spec";
import {
  ABOUT,
  bakeryMapped,
  bakerySite,
  body,
  CONTACT,
  HOME,
  MENU,
  ORIGIN,
  page,
  siteOf,
} from "./scrape-helpers";
import { publicResolver, routeFetch } from "../scrape/net";

// P7.6: the old site's addresses redirect to the new site's pages. Built in
// code from the crawl (the pages read) and the plan (which page fed which
// slot), never by the model.

const redirectsOf = (site: SiteExtract) =>
  scrapedRedirects(planScrapedSite(site));

/** The new page paths of a plan: `/` and `/<slug>`. */
const newPaths = (plan: ScrapePlan) =>
  plan.pages.map((p) => (p.slug === "" ? "/" : `/${p.slug}`));

const STORY = "<h2>Our story</h2><p>We started baking in 2014.</p>";
const NEWS = body(
  `<main><h1>Latest news</h1><p>New opening hours.</p>${STORY}</main>`,
);
const UNUSED = body(
  "<main><h1>Opening day</h1><p>We opened on a sunny Monday.</p></main>",
);
/** A page with no text (P8.7: the only kind of page read that is not kept). */
const BLANK = body('<main><img src="/img/a.jpg" alt=""></main>');

describe("oldSitePath", () => {
  it("keeps the path only: no origin, query or fragment", () => {
    expect(oldSitePath(`${ORIGIN}/menu?lang=en#cakes`)).toBe("/menu");
    expect(oldSitePath(`${ORIGIN}/`)).toBe("/");
    expect(oldSitePath(`${ORIGIN}/?page_id=2`)).toBe("/");
  });

  it("drops trailing slashes and repeated slashes, except the root", () => {
    expect(oldSitePath(`${ORIGIN}/about-us/`)).toBe("/about-us");
    expect(oldSitePath(`${ORIGIN}/a//b///`)).toBe("/a/b");
    expect(oldSitePath(`${ORIGIN}//`)).toBe("/");
  });

  it("keeps case and percent-encoding as the old site served them", () => {
    expect(oldSitePath(`${ORIGIN}/Caf%C3%A9`)).toBe("/Caf%C3%A9");
    expect(oldSitePath(`${ORIGIN}/a b`)).toBe("/a%20b");
  });
});

describe("planScrapedSite: which slots each page read fed", () => {
  it("records every page read, in crawl order, with the slots it fed", () => {
    const site = siteOf({
      "/": HOME,
      "/about-us": ABOUT,
      "/news": NEWS,
      "/blog/opening-day": UNUSED,
    });
    // P8.7: a page no kind names is a page of its own, with its own slots.
    expect(planScrapedSite(site).sourcePages).toEqual([
      { url: `${ORIGIN}/`, slots: ["hero"] },
      { url: `${ORIGIN}/about-us`, slots: ["about"] },
      {
        url: `${ORIGIN}/news`,
        slots: ["custom", "about"],
        pageId: "page_news",
      },
      {
        url: `${ORIGIN}/blog/opening-day`,
        slots: ["custom"],
        pageId: "page_blog_opening-day",
      },
    ]);
  });
});

describe("scrapedRedirects", () => {
  it("sends each old page to the new page its content went to", () => {
    // About-us → about, menu → services; /contact is the new contact page's
    // own address, so it needs no redirect.
    expect(redirectsOf(bakerySite())).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
  });

  it("sends the home page read at another address to /, and never redirects /", () => {
    const site = siteOf({ "/home": HOME, "/about-us": ABOUT });
    expect(redirectsOf(site)).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/home", to: "/" },
    ]);
    expect(redirectsOf(bakerySite()).some((r) => r.from === "/")).toBe(false);
  });

  it("keeps a page whose blocks have a kind as a page of its own at its old address: no redirect (P8.7)", () => {
    // Before P8.7, /news's "Our story" fed the about and /news redirected there.
    const withAbout = siteOf({ "/": HOME, "/about": ABOUT, "/news": NEWS });
    expect(redirectsOf(withAbout)).toEqual([]);
    const onHome = siteOf({ "/": HOME, "/news": NEWS });
    expect(redirectsOf(onHome)).toEqual([]);
  });

  it("sends a page with no text to the home page (still listed in warnings)", () => {
    const site = siteOf({
      "/": HOME,
      "/blog/opening-day": UNUSED,
      "/blank": BLANK,
    });
    const plan = planScrapedSite(site);
    expect(scrapedRedirects(plan)).toEqual([{ from: "/blank", to: "/" }]);
    expect(plan.warnings).toContain(
      `Not used: ${ORIGIN}/blank (the page has no text).`,
    );
  });

  it("keeps a kind's page whose section is left out as a page of its own at its old address (P8.7)", () => {
    // A contact page with no email, phone or address: no contact section.
    const site = siteOf({
      "/": HOME.replace(/<a href="mailto:[^"]*">[^<]*<\/a>/, ""),
      "/contact-us": body("<main><h1>Contact</h1><p>Drop by.</p></main>"),
    });
    const plan = planScrapedSite(site);
    expect(plan.slots).not.toContain("contact");
    expect(plan.pages.map((p) => p.slug)).toEqual(["", "contact-us"]);
    expect(scrapedRedirects(plan)).toEqual([]);
  });

  it("matches old addresses with or without a trailing slash and ignores queries", () => {
    const site = siteOf({
      "/": HOME,
      "/about-us/": ABOUT,
      "/menu?lang=en": MENU,
      "/?page_id=7": UNUSED,
    });
    expect(redirectsOf(site)).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
  });

  it("keeps one redirect per old path (the first page read wins), whatever the case", () => {
    const site = siteOf({
      "/": HOME,
      "/menu?page=1": MENU,
      "/old?page=1": BLANK,
      "/old?page=2": BLANK,
      "/OLD/": BLANK,
    });
    expect(redirectsOf(site)).toEqual([
      { from: "/menu", to: "/services" },
      { from: "/old", to: "/" },
    ]);
  });

  it("never redirects a new page's own address, in any case, so there are no loops or chains", () => {
    const site = siteOf({
      "/": HOME,
      "/About": ABOUT,
      "/services": MENU,
      "/contact": CONTACT,
      "/news": NEWS,
    });
    const plan = planScrapedSite(site);
    const redirects = scrapedRedirects(plan);
    const paths = newPaths(plan).map((p) => p.toLowerCase());
    // /About is the about page's own address; /news is a page of its own.
    expect(redirects).toEqual([]);
    for (const { from, to } of scrapedRedirects(planScrapedSite(bakerySite())))
      expect(from).not.toBe(to);
    for (const r of redirects) {
      expect(paths).not.toContain(r.from.toLowerCase());
      expect(paths).toContain(r.to);
    }
  });

  it("leaves out a page that ended on another site after redirects", () => {
    const site = extractSite(
      [page(`${ORIGIN}/`, HOME), page("https://other.example/about-us", ABOUT)],
      [],
    );
    expect(redirectsOf(site)).toEqual([]);
    // The same page on the home page's origin would get one.
    expect(redirectsOf(siteOf({ "/": HOME, "/about-us": ABOUT }))).toEqual([
      { from: "/about-us", to: "/about" },
    ]);
  });

  it("is deterministic: sorted by old path, whatever the crawl order", () => {
    const a = siteOf({
      "/": HOME,
      "/menu": MENU,
      "/blog/opening-day": UNUSED,
      "/about-us": ABOUT,
    });
    const b = siteOf({
      "/": HOME,
      "/about-us": ABOUT,
      "/blog/opening-day": UNUSED,
      "/menu": MENU,
    });
    const expected: Redirect[] = [
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ];
    expect(redirectsOf(a)).toEqual(expected);
    expect(redirectsOf(b)).toEqual(expected);
    expect(redirectsOf(a)).toEqual(redirectsOf(a));
  });

  it("gives no redirects for a one-page source read at /", () => {
    expect(redirectsOf(siteOf({ "/": HOME }))).toEqual([]);
  });
});

describe("applyScrapedContent: redirects in the spec", () => {
  it("writes the redirects into the mapped spec, which passes siteSpecSchema", () => {
    const { spec } = bakeryMapped();
    expect(spec.redirects).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
    expect(siteSpecSchema.parse(spec)).toEqual(spec);
  });
});

describe("scrapedRedirects after a crawl that was redirected (P7.9)", () => {
  // The person typed the bare http address; the site lives on https://www.
  // The pages read are all on the final origin, so their paths redirect.
  it("gives the old site's paths on the origin the crawl landed on", async () => {
    const WWW = "https://www.fennel.example";
    const html = (body: string) => ({ type: "text/html", body });
    const { fetch } = routeFetch({
      "http://fennel.example/": { status: 301, location: `${WWW}/` },
      [`${WWW}/`]: html(HOME),
      [`${WWW}/about-us`]: html(ABOUT),
      [`${WWW}/menu`]: html(MENU),
      [`${WWW}/contact`]: html(CONTACT),
    });
    const crawl = await crawlSite("http://fennel.example/", {
      scraper: createFetchScraper({ fetch, resolve: publicResolver }),
      robots: (origin) =>
        fetchRobots(origin, { fetch, resolve: publicResolver }),
    });
    expect(crawl.pages.map((p) => p.url)).toEqual([
      `${WWW}/`,
      `${WWW}/about-us`,
      `${WWW}/menu`,
      `${WWW}/contact`,
    ]);
    expect(redirectsOf(extractSite(crawl.pages, []))).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
  });
});
