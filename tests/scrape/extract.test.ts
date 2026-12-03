import { describe, expect, it } from "vitest";
import {
  extractColours,
  extractFonts,
  extractSite,
  extractStructure,
  fetchStylesheets,
  type ScrapedPage,
} from "@/scrape";
import { publicResolver } from "./net";

// P7.2: from the pages read in P7.1 to what the mapping (P7.3) and the
// confirm step (P7.5) need: each page's blocks of content, the navigation, the
// logo, and the colours and fonts the site uses. Pure, except for reading a
// few linked stylesheets through a fetch that is passed in.

const HOME = `<!doctype html><html><head>
<title>Fennel &amp; Flour</title>
<meta name="description" content="A family bakery in Bristol.">
<meta name="theme-color" content="#7A3E1D">
<link rel="stylesheet" href="/css/site.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@400;700&amp;family=Inter&amp;display=swap">
<style>
  body { background: #FFF8F0; color: #2b1d14; font-family: "Inter", Arial, sans-serif; }
  h1, h2 { font-family: 'Lora', Georgia, serif; color: rgb(122, 62, 29); }
  .button { background-color: #7a3e1d; color: #fff; }
  .icon { font-family: "Font Awesome 6 Free"; }
</style>
</head><body>
<header>
  <a href="/"><img src="/img/logo.png" alt="Fennel & Flour logo"></a>
  <nav><a href="/">Home</a> <a href="/menu">Our Menu</a> <a href="/visit#map">Visit</a>
  <a href="https://instagram.com/fennel">Instagram</a></nav>
</header>
<main>
  <p>Open every day from 7am.</p>
  <h1>Bread worth getting up for</h1>
  <p>Sourdough, pastries and cakes.</p>
  <a class="button" href="/menu">See the menu</a>
  <h2>Our story</h2>
  <p>We started in 2014.</p>
  <ul><li>Local flour</li><li>Slow dough</li></ul>
  <img src="/img/oven.jpg" alt="The oven">
  <h2>Visit us</h2>
  <p style="color: #335533">12 Mill Lane, Bristol</p>
</main>
<footer><p>© 2026 Fennel &amp; Flour</p></footer>
</body></html>`;

const page = (url: string, html: string): ScrapedPage => ({
  url,
  status: 200,
  title: "",
  html,
  text: "",
  links: [],
  images: [],
});

describe("extractStructure", () => {
  it("splits a page into blocks by its headings, with paragraphs, list items, pictures and links", () => {
    const result = extractStructure(page("https://bakery.example/", HOME));
    expect(result.title).toBe("Fennel & Flour");
    expect(result.description).toBe("A family bakery in Bristol.");
    expect(result.blocks.map((b) => [b.level, b.heading])).toEqual([
      [0, ""],
      [1, "Bread worth getting up for"],
      [2, "Our story"],
      [2, "Visit us"],
    ]);
    const [intro, hero, story, visit] = result.blocks;
    expect(intro!.paragraphs).toEqual(["Open every day from 7am."]);
    expect(hero!.paragraphs).toEqual(["Sourdough, pastries and cakes."]);
    expect(hero!.links).toEqual([
      { label: "See the menu", href: "https://bakery.example/menu" },
    ]);
    expect(story!.paragraphs).toEqual([
      "We started in 2014.",
      "Local flour",
      "Slow dough",
    ]);
    expect(story!.images).toEqual([
      { src: "https://bakery.example/img/oven.jpg", alt: "The oven" },
    ]);
    expect(visit!.paragraphs).toEqual(["12 Mill Lane, Bristol"]);
  });

  it("keeps the header and footer out of the blocks, and reads the footer's text on its own", () => {
    const result = extractStructure(page("https://bakery.example/", HOME));
    const all = result.blocks.flatMap((b) => b.paragraphs).join(" ");
    expect(all).not.toContain("©");
    expect(result.footer).toEqual(["© 2026 Fennel & Flour"]);
  });

  // P7.3: the mapping writes contact details only from the source, never from
  // the model. Links keep http(s) only, so mailto: and tel: are read here.
  it("reads the page's language and its contact details: mailto:, tel: and <address>, anywhere on the page, once each", () => {
    const html = `<html lang=" en-GB "><head><title>Contact</title></head><body>
<header><a href="tel:+44%20117%20496%200000">Call us</a></header>
<main>
  <h2>Get in touch</h2>
  <p><a href="mailto:Hello@Bakery.example?subject=Order">Email us</a></p>
  <p><a href="mailto:not-an-address">broken</a> <a href="tel:call-me">broken</a></p>
  <address>12 Mill Lane<br>  Bristol<br>BS1 4AA</address>
</main>
<footer><a href="mailto:hello@bakery.example">hello@bakery.example</a>
<a href="tel:+44 117 496 0000">+44 117 496 0000</a></footer>
</body></html>`;
    const result = extractStructure(page("https://bakery.example/c", html));
    expect(result.language).toBe("en-GB");
    expect(result.contact).toEqual({
      emails: ["hello@bakery.example"],
      phones: ["+44 117 496 0000"],
      addresses: ["12 Mill Lane\nBristol\nBS1 4AA"],
    });
  });

  it("gives an empty language and no contact details when the page has none", () => {
    const result = extractStructure(page("https://bakery.example/", HOME));
    expect(result.language).toBe("");
    expect(result.contact).toEqual({ emails: [], phones: [], addresses: [] });
  });
});

describe("extractSite", () => {
  it("finds the navigation of the first page (same site, labels, no #…) and the logo", () => {
    const site = extractSite([page("https://bakery.example/", HOME)], []);
    expect(site.navigation).toEqual([
      { label: "Home", href: "https://bakery.example/" },
      { label: "Our Menu", href: "https://bakery.example/menu" },
      { label: "Visit", href: "https://bakery.example/visit" },
    ]);
    expect(site.logo).toEqual({
      src: "https://bakery.example/img/logo.png",
      alt: "Fennel & Flour logo",
    });
    expect(site.pages).toHaveLength(1);
  });
});

describe("extractColours", () => {
  it("counts the colours by what they colour, in hex, most used first, with the theme colour", () => {
    const colours = extractColours([HOME], []);
    expect(colours.themeColor).toBe("#7a3e1d");
    expect(colours.background[0]).toEqual({ hex: "#fff8f0", count: 1 });
    expect(colours.background.map((c) => c.hex)).toContain("#7a3e1d");
    expect(colours.text.map((c) => c.hex)).toEqual(
      expect.arrayContaining(["#2b1d14", "#7a3e1d", "#ffffff", "#335533"]),
    );
  });

  it("reads linked stylesheets too, and colours from custom properties as accents", () => {
    const colours = extractColours(
      [],
      [":root { --brand: #0B5FFF; } a { color: #0b5fff; border-color: #ccc; }"],
    );
    expect(colours.accent.map((c) => c.hex)).toEqual(
      expect.arrayContaining(["#0b5fff", "#cccccc"]),
    );
    expect(colours.text).toEqual([{ hex: "#0b5fff", count: 1 }]);
  });

  it("ignores transparent and mostly transparent colours", () => {
    const colours = extractColours(
      [],
      ["a { color: rgba(0,0,0,0.1); background: transparent; }"],
    );
    expect(colours.text).toEqual([]);
    expect(colours.background).toEqual([]);
  });
});

describe("extractFonts", () => {
  it("lists the families the site sets and loads, most used first, without generic or icon fonts", () => {
    const fonts = extractFonts([HOME], []);
    expect(fonts.map((f) => f.family)).toEqual(["Inter", "Lora"]);
    expect(fonts.find((f) => f.family === "Lora")?.googleFonts).toBe(true);
  });
});

describe("fetchStylesheets", () => {
  it("reads the linked stylesheets of a page, a few and small ones only, and skips what fails", async () => {
    const asked: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      asked.push(url);
      if (url === "https://bakery.example/css/site.css") {
        return new Response("body { color: #123456 }", {
          headers: { "content-type": "text/css" },
        });
      }
      return new Response("nope", { status: 500 });
    }) as typeof globalThis.fetch;
    const css = await fetchStylesheets(page("https://bakery.example/", HOME), {
      resolve: publicResolver,
      fetch,
    });
    expect(css).toEqual(["body { color: #123456 }"]);
    // Google's font CSS is not a colour source and is not asked for.
    expect(asked).toEqual(["https://bakery.example/css/site.css"]);
  });

  it("goes through the address guard (P7.8): a stylesheet at a private address is never asked for", async () => {
    const asked: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      asked.push(String(input));
      return new Response("body { color: #654321 }", {
        status: 301,
        headers: {
          "content-type": "text/css",
          location: "http://10.0.0.2/site.css",
        },
      });
    }) as typeof globalThis.fetch;
    const html = `<!doctype html><html><head>
      <link rel="stylesheet" href="http://127.0.0.1/a.css">
      <link rel="stylesheet" href="https://cdn.example/b.css">
    </head><body></body></html>`;
    const css = await fetchStylesheets(page("https://bakery.example/", html), {
      resolve: publicResolver,
      fetch,
    });
    expect(css).toEqual([]);
    expect(asked).toEqual(["https://cdn.example/b.css"]);
  });
});
