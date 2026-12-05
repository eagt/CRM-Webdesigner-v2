import type { Redirect } from "@/spec";
import type { ScrapePlan, ScrapeSlot } from "./scrape-plan";

/**
 * Redirects from the old site's addresses to the new site's pages (P7.6).
 * Built in code from the pages read (the crawl) and the plan (which page fed
 * which slot), never by the model. Pure: no network, no clock.
 *
 * - An old address is the PATH of a page read on the home page's origin:
 *   no origin, query or fragment; repeated and trailing slashes removed
 *   (except `/`); case and percent-encoding kept as served. A page that ended
 *   on another origin after the old site's own redirects is left out.
 * - A page goes to the page of its own it became (P8.7), else to the new page
 *   that holds the first slot it fed; the home page and a page that fed
 *   nothing (read but not used, or its slot or page was left out) go to `/`. Pages skipped by the crawl (robots.txt, an error) or not
 *   reached get none: they were not read.
 * - An old path that is a new page's own address (compared ignoring case) gets
 *   none: the new page answers there. Targets are always new page addresses,
 *   so there are no self-redirects, chains or loops.
 * - One redirect per old path (ignoring case), the first page read wins;
 *   sorted by old path, so the same input always gives the same list.
 * - Targets are page paths (`/about`), whatever `meta.layout`; on a one-page
 *   site the export's redirect files (P9.5) turn them into `/#about`.
 */

/** The old address of a page: its path only, without trailing or repeated slashes. */
export function oldSitePath(url: string): string {
  const path = new URL(url).pathname.replace(/\/{2,}/g, "/");
  return path === "/" ? path : path.replace(/\/$/, "");
}

const pagePath = (slug: string) => (slug === "" ? "/" : `/${slug}`);

export function scrapedRedirects(plan: ScrapePlan): Redirect[] {
  const [home] = plan.sourcePages;
  if (!home) return [];
  const origin = new URL(home.url).origin;

  const pageOfSlot = new Map<ScrapeSlot, string>();
  const pathOfPage = new Map<string, string>();
  for (const page of plan.pages) {
    pathOfPage.set(page.pageId, pagePath(page.slug));
    // A page of its own's slots are its own, not the site's.
    if (page.own) continue;
    for (const slot of page.slots) pageOfSlot.set(slot, pagePath(page.slug));
  }
  const taken = new Set(plan.pages.map((p) => pagePath(p.slug).toLowerCase()));

  const byPath = new Map<string, Redirect>();
  plan.sourcePages.forEach((source, index) => {
    const url = new URL(source.url);
    if (url.origin !== origin) return;
    const from = oldSitePath(source.url);
    const key = from.toLowerCase();
    if (taken.has(key) || byPath.has(key)) return;
    const own = source.pageId ? pathOfPage.get(source.pageId) : undefined;
    const slot =
      index === 0 || source.pageId
        ? undefined
        : source.slots.find((s) => pageOfSlot.has(s));
    byPath.set(key, {
      from,
      to: own ?? (slot ? pageOfSlot.get(slot)! : "/"),
    });
  });

  return [...byPath.values()].sort((a, b) =>
    a.from < b.from ? -1 : a.from > b.from ? 1 : 0,
  );
}
