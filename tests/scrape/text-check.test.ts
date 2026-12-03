import { describe, expect, it } from "vitest";
import {
  checkSiteText,
  contentCharacters,
  extractSite,
  extractStructure,
  hasScripts,
  importAddress,
  MIN_CONTENT_CHARACTERS,
  requireReadableText,
  ScrapeError,
  type ScrapedPage,
} from "@/scrape";

// P7.7: a page whose text is written by JavaScript after it loads comes back
// nearly empty from the plain-fetch scraper (P7.1). These tests pin how that
// is told apart from a page that is simply short, and when the import stops.
// Synthetic pages only; nothing touches the network.

const ORIGIN = "https://shop.example";

const page = (path: string, html: string): ScrapedPage => ({
  url: `${ORIGIN}${path}`,
  status: 200,
  title: "",
  html,
  text: "",
  links: [],
  images: [],
});

const doc = (head: string, body: string) =>
  `<!doctype html><html lang="en"><head><title>Shop</title>${head}</head><body>${body}</body></html>`;

/** An app shell: a menu and a footer from the server, the rest from a bundle. */
const SHELL = doc(
  `<script type="module" src="/assets/index-4f2a.js"></script>`,
  `<header><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a></nav></header>
   <div id="root"></div>
   <noscript>You need to enable JavaScript to run this app.</noscript>
   <footer><p>© 2026 Shop Example Ltd. All rights reserved.</p></footer>`,
);

const ARTICLE = doc(
  `<script src="/js/analytics.js"></script>`,
  `<main><h1>Fresh bread every morning</h1>
   <p>We bake sourdough, rye and seeded loaves before sunrise, six days a week, in our small bakery by the river.</p>
   <p>Come in for a coffee and a warm pastry, or order a celebration cake for the weekend.</p></main>`,
);

/** Short but real: no scripts, a heading and one line. */
const SHORT = doc(
  "",
  `<main><h1>Coming soon</h1><p>Opening in May.</p></main>`,
);

describe("contentCharacters", () => {
  it("counts the letters and digits of the headings and paragraphs, not the menu, footer or noscript", () => {
    const shell = extractStructure(page("/", SHELL));
    expect(contentCharacters(shell)).toBe(0);
    const short = extractStructure(page("/", SHORT));
    // "Coming soon" (10) + "Opening in May" (12)
    expect(contentCharacters(short)).toBe(22);
  });

  it("counts characters, not words, so text without spaces between words is not mistaken for nearly empty", () => {
    const text = "我们每天早上烘焙新鲜的面包".repeat(12);
    const extracted = extractStructure(
      page(
        "/",
        doc("<script src='/a.js'></script>", `<main><p>${text}</p></main>`),
      ),
    );
    expect(contentCharacters(extracted)).toBe(text.length);
    expect(contentCharacters(extracted)).toBeGreaterThanOrEqual(
      MIN_CONTENT_CHARACTERS,
    );
  });
});

describe("hasScripts", () => {
  it.each([
    ["an external script", `<script src="/app.js"></script>`],
    ["a module", `<script type="module" src="/app.js"></script>`],
    ["inline code", `<script>document.body.append("hi")</script>`],
    ["text/javascript", `<script type="text/javascript">run()</script>`],
  ])("finds %s", (_name, head) => {
    expect(hasScripts(doc(head, "<p>x</p>"))).toBe(true);
  });

  it.each([
    ["no script", ""],
    [
      "structured data",
      `<script type="application/ld+json">{"@type":"Bakery"}</script>`,
    ],
    ["page data", `<script type="application/json" id="data">{"a":1}</script>`],
    ["an empty inline script", `<script>  </script>`],
    ["a template", `<script type="text/template"><p>{{name}}</p></script>`],
  ])("ignores %s", (_name, head) => {
    expect(hasScripts(doc(head, "<p>x</p>"))).toBe(false);
  });
});

describe("checkSiteText", () => {
  const check = (pages: ScrapedPage[]) =>
    checkSiteText(pages, extractSite(pages, []));

  it("a site with text is ok", () => {
    const result = check([page("/", ARTICLE)]);
    expect(result.status).toBe("ok");
    expect(result.pages).toEqual([
      expect.objectContaining({
        url: `${ORIGIN}/`,
        status: "ok",
        scripts: true,
      }),
    ]);
  });

  it("an app shell (nearly empty, with scripts) needs JavaScript", () => {
    const result = check([page("/", SHELL), page("/about", SHELL)]);
    expect(result.status).toBe("needs-javascript");
    expect(result.pages.map((p) => p.status)).toEqual([
      "needs-javascript",
      "needs-javascript",
    ]);
  });

  it("a short page without scripts has little text, and is not taken for a JavaScript site", () => {
    const result = check([page("/", SHORT)]);
    expect(result.status).toBe("little-text");
    expect(result.pages[0]).toMatchObject({
      status: "little-text",
      scripts: false,
      characters: 22,
    });
  });

  it("one page with text is enough: the others are listed, the site is ok", () => {
    const result = check([
      page("/", ARTICLE),
      page("/shop", SHELL),
      page("/soon", SHORT),
    ]);
    expect(result.status).toBe("ok");
    expect(result.pages.map((p) => [p.url, p.status])).toEqual([
      [`${ORIGIN}/`, "ok"],
      [`${ORIGIN}/shop`, "needs-javascript"],
      [`${ORIGIN}/soon`, "little-text"],
    ]);
  });

  it("nearly empty everywhere, with scripts on one page, needs JavaScript", () => {
    expect(check([page("/", SHORT), page("/app", SHELL)]).status).toBe(
      "needs-javascript",
    );
  });

  it("refuses an extract that does not match the pages", () => {
    const pages = [page("/", ARTICLE)];
    expect(() => checkSiteText(pages, extractSite([], []))).toThrow();
  });
});

describe("requireReadableText", () => {
  const check = (pages: ScrapedPage[]) =>
    checkSiteText(pages, extractSite(pages, []));

  it("stops a JavaScript site before anything is written, with a ScrapeError the screen can name", () => {
    let thrown: unknown;
    try {
      requireReadableText(check([page("/", SHELL)]));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ScrapeError);
    expect(thrown).toMatchObject({
      kind: "needs-javascript",
      url: `${ORIGIN}/`,
    });
  });

  it("lets a site with text, or with little text, go on", () => {
    expect(() =>
      requireReadableText(check([page("/", ARTICLE)])),
    ).not.toThrow();
    expect(() => requireReadableText(check([page("/", SHORT)]))).not.toThrow();
  });
});

describe("importAddress", () => {
  it("tidies what the person typed into the address the crawl starts from", () => {
    expect(importAddress(" example.com/about#team ").href).toBe(
      "https://example.com/about",
    );
  });

  it("refuses an address inside a private network before anything is fetched (P7.8)", () => {
    for (const raw of [
      "localhost:3000",
      "http://127.0.0.1/",
      "10.0.0.5",
      "https://192.168.1.1/admin",
      "http://[::1]/",
      "http://169.254.169.254/latest/meta-data/",
      "intranet/wiki",
      "https://metadata.google.internal/",
      "https://example.com:8080/",
    ]) {
      expect(() => importAddress(raw)).toThrow(
        expect.objectContaining({ kind: "unsafe-address" }),
      );
    }
  });

  it("refuses what is not a web address, with kind invalid-url", () => {
    for (const raw of ["", "ftp://example.com", "https://u:p@example.com"]) {
      expect(() => importAddress(raw)).toThrow(
        expect.objectContaining({ kind: "invalid-url" }),
      );
    }
  });
});
