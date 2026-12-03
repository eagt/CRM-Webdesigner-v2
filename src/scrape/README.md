# src/scrape

Reading an existing website for the URL path (Phase 7): fetch its pages, parse them, keep to its robots.txt and to our limits.

**Principle:** an exported site must run without our servers. The scraper runs only on our servers, when a site is imported; nothing an export needs (`spec`, `sections`, `renderer`) may import it (enforced by lint).

**Belongs here:** fetching and parsing pages (`fetch-scraper.ts`, `parse.ts`), robots.txt (`robots.ts`), the crawl and its limits (`crawl.ts`), fetching a picture and reading its size (`picture.ts`, `image-size.ts`, P7.4), and the plain types they return (`types.ts`). Later: the deeper extraction of P7.2 (structure, navigation, colours, fonts) and the address checks of P7.8.

**Must not:** import from `sections`, `renderer`, `editor`, `crm`, `ai` or `export` (enforced by lint); call the AI (mapping is `src/ai`, P7.3); touch the database or storage (importing media is `src/crm`, P7.4); run in the browser; be called by tests (tests pass a fake `fetch`, or use `tests/mocks/scraper.ts`).

## How it reads a site (P7.1)

- **Choice:** plain `fetch` and an HTML parser on our server (`parse5`, MIT; robots.txt with `robots-parser`, MIT). Free, no account, no browser. A page whose text is written by JavaScript after it loads comes back nearly empty; P7.7 tells the person. Firecrawl (1,000 free pages a month, needs an account; AGPL if self-hosted) or a browser can be added later as another `Scraper` behind the same interface. Vercel Hobby runs a function for up to 300 s with Fluid compute (on by default), so a crawl's time budget must stay well under that.
- `createFetchScraper({ fetch?, userAgent?, timeoutMs?, maxBytes? })`: one page. http(s) only; a plain user agent (`SCRAPER_USER_AGENT`, names no person or product); 10 s and 2 MB per page by default; HTML only. Errors are `ScrapeError` with a `kind`: `invalid-url`, `blocked`, `http`, `not-html`, `too-large`, `timeout`, `network`.
- `extractPage(html, url)`: title, visible text (no script, style or template; one block per line), links and pictures, made absolute (with `<base href>`), links without `#…`, each once.
- `fetchRobots(origin)`: RFC 9309: no robots.txt (4xx) allows everything; a server error or no answer allows nothing.
- `crawlSite(url, { scraper, robots, maxPages = 10, timeBudgetMs = 60 s })`: breadth first, the same origin only, each page once (no `#…`, no trailing slash), links to files (PDF, pictures, archives) not followed. The first page must be readable and allowed (else it throws); a later page that fails or is not allowed is listed in `skipped`. `stoppedBy` says which limit ended it.
- **What a site is made of (P7.2)**, `extract.ts`: `extractSite(pages, stylesheets)` gives each page's blocks (split at `h1` to `h3`, with paragraphs, pictures and labelled links), title, description and footer; the first page's menu and logo; the colours its CSS uses, counted by role (`background`, `text`, `accent`) with `themeColor`; and its fonts, most used first, with `googleFonts`. `fetchStylesheets(page, { fetch })` reads a few linked stylesheets for it. Counting only: P7.5 chooses.
- **Language and contact details (P7.3)**: each extracted page also has `language` (`<html lang>`, or "") and `contact` (emails from `mailto:`, phones from `tel:`, the text of each `<address>`, anywhere on the page, once each). The mapping in `src/ai` puts these in the contact section and never asks the AI for them.
- **Pictures (P7.4)**: `fetchPicture(url, { fetch, timeoutMs = 10 s, maxBytes = 5 MB })` fetches one picture with the page scraper's rules (http(s) only, its user agent, a size and a time cap; `readLimited` in `read.ts` is shared). The server must call it one of `PICTURE_TYPES` (JPEG, PNG, WebP, AVIF, GIF: the media library's) and the bytes must be one: `imageSize(bytes)` reads the type and dimensions from the header, without decoding and without a dependency; the type returned is the bytes'. SVG and anything else is `ScrapeError("not-image")`. Storing it is `src/crm` (`media/import.ts`).
- **Not yet:** private and internal addresses are not blocked (P7.8). No route or screen calls the scraper until then.
