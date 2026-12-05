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

/**
 * A yoga studio (P8.6b): every kind of source text the URL path maps since
 * the new section types. Home holds why-choose-us (features), the studio's
 * story (about), a block no section takes ("The studio", a custom section)
 * and what students say (testimonials, with sub-headings); classes, pricing,
 * team, FAQ, a gallery of three pictures (P8.6c) and contact are pages of
 * their own.
 */
export const STUDIO = "https://stillwater.example";

export const STUDIO_PAGES: Record<string, string> = {
  "/": `<html lang="en-GB"><head><title>Stillwater Yoga | Leeds</title>
<meta name="description" content="Small yoga classes in central Leeds, for every body."></head><body>
<main>
  <h1>Yoga for every body</h1><p>Small classes in central Leeds.</p>
  <h2>Why choose us</h2>
  <h3>Small classes</h3><p>No more than ten people in a class.</p>
  <h3>Mats provided</h3><p>Everything you need is in the room.</p>
  <h2>Our story</h2><p>Asha opened the studio in 2015 above the market.</p>
  <h2>The studio</h2><p>A bright room with space for ten mats and a quiet corner for tea.</p>
  <h2>What our students say</h2>
  <p>"The calmest hour of my week." Priya</p>
  <p>"Friendly teachers and a lovely room." Sam</p>
</main></body></html>`,
  "/classes": `<html lang="en-GB"><head><title>Classes</title></head><body><main>
  <h1>Classes</h1>
  <h2>Hatha</h2><p>Slow, steady and good for beginners.</p>
  <h2>Vinyasa</h2><p>Flowing classes that build strength.</p>
</main></body></html>`,
  "/pricing": `<html lang="en-GB"><head><title>Prices</title></head><body><main>
  <h1>Prices</h1>
  <h2>Drop-in</h2><p>£12 per class.</p>
  <h2>Ten-class pass</h2><p>£100, valid for three months.</p>
</main></body></html>`,
  "/team": `<html lang="en-GB"><head><title>Team</title></head><body><main>
  <h1>Meet the team</h1>
  <h2>Asha Patel</h2><p>Founder and lead teacher. Asha has taught since 2010.</p>
  <h2>Tom Reed</h2><p>Teacher. Tom teaches the Vinyasa classes.</p>
</main></body></html>`,
  "/faq": `<html lang="en-GB"><head><title>FAQ</title></head><body><main>
  <h1>Frequently asked questions</h1>
  <h2>Do I need experience?</h2><p>No. Every class welcomes beginners.</p>
  <h2>What should I bring?</h2><p>Comfortable clothes. Mats are provided.</p>
</main></body></html>`,
  "/gallery": `<html lang="en-GB"><head><title>Gallery</title></head><body><main>
  <h1>Gallery</h1><p>The studio through the year.</p>
  <img src="/img/room.jpg" alt="The room in the morning">
  <img src="/img/class.jpg" alt="A Hatha class">
  <img src="/img/tea.jpg" alt="">
</main></body></html>`,
  "/contact": `<html lang="en-GB"><head><title>Contact</title></head><body><main>
  <h1>Find us</h1><p>Above the market.</p>
  <address>3 Market Street<br>Leeds</address>
  <p><a href="mailto:hello@stillwater.example">hello@stillwater.example</a></p>
</main></body></html>`,
};

export function studioSite(): SiteExtract {
  return extractSite(
    Object.entries(STUDIO_PAGES).map(([path, html]) =>
      page(`${STUDIO}${path}`, html),
    ),
    [],
  );
}

/** The studio mapped with its recorded answer, as the picture import receives it (P8.6c). */
export function studioMapped() {
  const plan = planScrapedSite(studioSite());
  const content = scrapedContentSchema(plan).parse(
    loadClaudeFixture("scrape-mapping-studio").response.toolUses![0]!.input,
  ) as ScrapedContent;
  return applyScrapedContent(
    { plan, content },
    {
      sourceUrl: `${STUDIO}/`,
      siteId: "pending",
      now: "2026-12-05T10:00:00.000Z",
      updatedBy: "user_1",
    },
  );
}
