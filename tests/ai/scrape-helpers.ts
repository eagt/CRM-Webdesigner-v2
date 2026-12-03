import {
  applyScrapedContent,
  planScrapedSite,
  scrapedContentSchema,
  type ScrapedContent,
} from "@/ai";
import { extractSite, type ScrapedPage, type SiteExtract } from "@/scrape";
import { loadClaudeFixture } from "../mocks/claude";

/**
 * Synthetic scraped sites for the mapping tests (P7.3). Written by hand, not
 * read from a real site; `extractSite` (P7.2, pure) turns them into what the
 * mapping reads, so the tests use the real extraction.
 */

export const page = (url: string, html: string): ScrapedPage => ({
  url,
  status: 200,
  title: "",
  html,
  text: "",
  links: [],
  images: [],
});

export const HOME = `<html lang="en-GB"><head>
<title>Fennel &amp; Flour | Bristol bakery</title>
<meta name="description" content="A family bakery in Bristol, baking sourdough and pastries every morning.">
</head><body>
<header><img src="/img/logo.png" alt="Fennel &amp; Flour logo">
<nav><a href="/">Home</a> <a href="/about-us">About</a> <a href="/menu">Menu</a> <a href="/contact">Contact</a></nav></header>
<main>
  <h1>Bread worth getting up for</h1>
  <p>Sourdough, pastries and cakes, baked before sunrise.</p>
  <img src="/img/loaf.jpg" alt="A sourdough loaf">
  <a href="https://shop.example/order">Order online</a>
</main>
<footer><p>© 2026 Fennel &amp; Flour</p>
<a href="mailto:hello@fennel.example">hello@fennel.example</a></footer>
</body></html>`;

export const ABOUT = `<html lang="en-GB"><head><title>About us</title></head><body>
<main>
  <h1>Our story</h1>
  <p>We started baking in a small kitchen in 2014 and opened the shop two years later.</p>
  <p>Call us on +44 117 496 0000 or write to hello@fennel.example to book a tour.</p>
  <img src="/img/oven.jpg" alt="The oven">
</main></body></html>`;

export const MENU = `<html lang="en-GB"><head><title>Menu</title></head><body>
<main>
  <h1>Our menu</h1>
  <h2>Bread</h2><p>Sourdough, rye and seeded loaves.</p>
  <h2>Pastries</h2><p>Croissants and cinnamon buns.</p>
  <h2>Cakes</h2><p>Celebration cakes made to order.</p>
</main></body></html>`;

export const CONTACT = `<html lang="en-GB"><head><title>Contact</title></head><body>
<main>
  <h1>Visit us</h1>
  <p>Open every day from 7am.</p>
  <address>12 Mill Lane<br>Bristol</address>
  <p><a href="tel:+44 117 496 0000">+44 117 496 0000</a></p>
</main></body></html>`;

export const ORIGIN = "https://fennel.example";

/** Home, about, menu and contact pages: every slot, each on its own page. */
export function bakerySite(): SiteExtract {
  return extractSite(
    [
      page(`${ORIGIN}/`, HOME),
      page(`${ORIGIN}/about-us`, ABOUT),
      page(`${ORIGIN}/menu`, MENU),
      page(`${ORIGIN}/contact`, CONTACT),
    ],
    [],
  );
}

/** A site of the given pages (path → HTML), the first being the home page. */
export function siteOf(pages: Record<string, string>): SiteExtract {
  return extractSite(
    Object.entries(pages).map(([path, html]) => page(`${ORIGIN}${path}`, html)),
    [],
  );
}

export const body = (inner: string, lang = "en") =>
  `<html lang="${lang}"><head><title>Test site</title></head><body>${inner}</body></html>`;

/**
 * The bakery site mapped with the synthetic answer (P7.3), as P7.4 receives
 * it: the spec, the picture addresses per section id and the logo.
 */
export function bakeryMapped() {
  const plan = planScrapedSite(bakerySite());
  const content = scrapedContentSchema(plan).parse(
    loadClaudeFixture("scrape-mapping-bakery").response.toolUses![0]!.input,
  ) as ScrapedContent;
  return applyScrapedContent(
    { plan, content },
    {
      sourceUrl: `${ORIGIN}/`,
      siteId: "pending",
      now: "2026-12-03T10:00:00.000Z",
      updatedBy: "user_1",
    },
  );
}
