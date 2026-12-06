import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import type { MediaFetcher } from "../src/export/media";
import { mockFontFetcher } from "../tests/helpers/font-fetcher";
import { buildExportPackage, type ExportPackage } from "../src/export/package";
import { redirectRules } from "../src/export/redirects";
import { SITE_FOLDER } from "../src/export/readme";
import { exportZip } from "../src/export/zip";
import { readSectionCss } from "../src/renderer/section-css";
import { serveStatic, type StaticServer } from "./support/static-server";

/**
 * P9.9: an exported zip, unzipped and served by a plain static server, makes
 * no request to our domains. Every page is loaded in Chromium and every request
 * is recorded; the only hosts the browser may reach are the ones the site's
 * own content names (its forms' endpoints, a redirect to another site and the
 * videos that stay online). Google's font hosts are not allowed: P9.10 puts the
 * fonts in the package, so the browser must read them from the static server.
 * Nothing needs the app or the database: the package is built here from a
 * fixture, with the fonts from a mock fetcher (no request to Google).
 */

/** Google's font hosts: never allowed (P9.10 self-hosts the fonts). */
const GOOGLE_FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

/** A real woff2 file, so the browser can decode the "downloaded" fonts. */
const FONT_FILE = new Uint8Array(
  readFileSync(join(process.cwd(), "tests/fixtures/fonts/test-font.woff2")),
);

/** A 1×1 PNG, so every picture decodes. */
const PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
);
const fetcher: MediaFetcher = {
  fetch: async (source) => (source.endsWith(".svg") ? SVG : PNG),
};

/**
 * Videos that stay online by design (P9.2, and the README says so): a `url`
 * video from its own host, YouTube and Vimeo from their embed hosts. They are
 * the site content's own third parties, never ours.
 */
function videoHosts(spec: unknown): string[] {
  const library =
    (spec as { mediaLibrary?: { source?: Record<string, string> }[] })
      .mediaLibrary ?? [];
  return library.flatMap(({ source }) => {
    if (source?.type === "url") return [new URL(source.url).host];
    if (source?.type === "youtube") return ["www.youtube-nocookie.com"];
    if (source?.type === "vimeo") return ["player.vimeo.com"];
    return [];
  });
}

/** Words that would name our servers inside the exported site. */
const OUR_DOMAINS = [/supabase/i, /vercel\.(app|com)/i, /localhost:3\d{3}/];

const fixture = (name: string, single = false): unknown => {
  const spec = JSON.parse(
    readFileSync(
      join(process.cwd(), `tests/fixtures/spec/${name}.json`),
      "utf8",
    ),
  ) as { meta: { layout?: string } };
  if (single) spec.meta.layout = "single";
  return spec;
};

interface Served {
  pkg: ExportPackage;
  root: string;
  server: StaticServer;
  pages: string[];
  /** Hosts the site's own content names, which the browser may reach. */
  contentHosts: string[];
}

const dirs: string[] = [];
const servers: StaticServer[] = [];

/** Build the package, zip it, unzip the zip, serve its `site/` folder. */
async function serve(spec: unknown): Promise<Served> {
  const pkg = await buildExportPackage(spec, {
    sectionCss: readSectionCss(),
    fetcher,
    fontFetcher: mockFontFetcher({ fileBytes: () => FONT_FILE }),
  });
  const entries = unzipSync(exportZip(pkg));
  const dir = mkdtempSync(join(tmpdir(), "export-static-"));
  dirs.push(dir);
  for (const [path, bytes] of Object.entries(entries)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  const root = join(dir, SITE_FOLDER);
  const server = await serveStatic(root);
  servers.push(server);
  const pages = Object.keys(entries)
    .filter((p) => p.startsWith(`${SITE_FOLDER}/`) && p.endsWith("index.html"))
    .map((p) => p.slice(SITE_FOLDER.length + 1, -"index.html".length));
  const contentHosts = [
    ...videoHosts(spec),
    ...pkg.forms.map((f) => f.host),
    ...redirectRules(spec)
      .filter((r) => /^https?:\/\//i.test(r.to))
      .map((r) => new URL(r.to).host),
  ];
  return { pkg, root, server, pages, contentHosts };
}

test.afterEach(async () => {
  while (servers.length) await servers.pop()?.close();
  while (dirs.length)
    rmSync(dirs.pop() as string, { recursive: true, force: true });
});

/**
 * Record every request the page makes. Anything off the static server is
 * answered with an empty reply (nothing leaves this machine) and listed.
 */
function recordRequests(page: Page, origin: string) {
  const outside: string[] = [];
  const inside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === origin) inside.push(url.pathname);
    else if (url.protocol === "http:" || url.protocol === "https:")
      outside.push(url.host);
  });
  return page
    .route(
      (url) => url.origin !== origin,
      (route) =>
        route.fulfill({ status: 200, contentType: "text/html", body: "ok" }),
    )
    .then(() => ({ outside, inside }));
}

const unexpected = (hosts: string[], allowed: string[]) =>
  [...new Set(hosts)].filter((h) => !allowed.includes(h));

const SITES: [string, () => unknown][] = [
  ["a several-page site (studio)", () => fixture("valid-studio")],
  ["a one-page site (studio)", () => fixture("valid-studio", true)],
  ["a restaurant site", () => fixture("valid-restaurant")],
];

for (const [name, load] of SITES) {
  test.describe(name, () => {
    test("every page loads with requests only to its own server", async ({
      page,
    }) => {
      const site = await serve(load());
      const seen = await recordRequests(page, site.server.origin);
      expect(site.pages.length).toBeGreaterThan(0);
      for (const path of site.pages) {
        const response = await page.goto(`${site.server.origin}/${path}`);
        expect(response?.status(), path).toBe(200);
        await page.waitForLoadState("load");
      }
      expect(unexpected(seen.outside, site.contentHosts)).toEqual([]);
    });

    test("the fonts come from the site's own fonts folder, and Google is never asked", async ({
      page,
    }) => {
      const site = await serve(load());
      const fontPaths = site.pkg.fonts
        .map((f) => f.path)
        .filter((p) => p.endsWith(".woff2"));
      expect(fontPaths.length).toBeGreaterThan(0);
      const seen = await recordRequests(page, site.server.origin);
      for (const path of site.pages) {
        await page.goto(`${site.server.origin}/${path}`);
        await page.waitForLoadState("load");
        await page.evaluate(() => document.fonts.ready);
      }
      const asked = seen.inside.filter((p) => p.endsWith(".woff2"));
      expect(asked.length).toBeGreaterThan(0);
      for (const p of asked) expect(p, p).toMatch(/^\/fonts\/[a-z0-9-]+\//);
      for (const host of GOOGLE_FONT_HOSTS)
        expect(seen.outside, host).not.toContain(host);
    });

    test("every @font-face rule resolves to a file the server holds, and the browser loads it", async ({
      page,
    }) => {
      const site = await serve(load());
      const css = site.pkg.files.find((f) => f.path === "site.css")!.contents;
      const urls = [...css.matchAll(/url\("(fonts\/[^"]+)"\)/g)].map(
        (m) => m[1]!,
      );
      expect(urls.length).toBeGreaterThan(0);
      for (const url of urls) {
        const response = await page.request.get(`${site.server.origin}/${url}`);
        expect(response.status(), url).toBe(200);
        expect(response.headers()["content-type"], url).toBe("font/woff2");
      }
      await page.goto(`${site.server.origin}/${site.pages[0]}`);
      const states = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].map((f) => f.status);
      });
      expect(states.length).toBeGreaterThan(0);
      expect(states).toContain("loaded");
      expect(states).not.toContain("error");
    });

    test("every font has its licence text with the copyright notice", async () => {
      const site = await serve(load());
      const licences = site.pkg.fonts.filter((f) =>
        f.path.endsWith("/OFL.txt"),
      );
      expect(licences.length).toBeGreaterThan(0);
      for (const l of licences) {
        const text = new TextDecoder().decode(l.bytes);
        expect(text, l.path).toMatch(/^Copyright /);
        expect(text, l.path).toMatch(/SIL Open Font License/);
      }
    });

    test("no file of the site names our servers", async () => {
      const site = await serve(load());
      for (const file of site.pkg.files) {
        if (typeof file.contents !== "string") continue;
        for (const pattern of OUR_DOMAINS)
          expect(file.contents, `${file.path} ${pattern}`).not.toMatch(pattern);
      }
    });

    test("every picture loads from the site's own media folder", async ({
      page,
    }) => {
      const site = await serve(load());
      const seen = await recordRequests(page, site.server.origin);
      for (const path of site.pages) {
        await page.goto(`${site.server.origin}/${path}`);
        await page.waitForLoadState("load");
        // Lazy pictures below the fold load only when scrolled to: ask for all.
        const broken = await page.evaluate(async () => {
          const images = [...document.images];
          for (const i of images) i.loading = "eager";
          await Promise.all(images.map((i) => i.decode().catch(() => null)));
          return images
            .filter((i) => !i.complete || i.naturalWidth === 0)
            .map((i) => i.currentSrc || i.src);
        });
        expect(broken, path).toEqual([]);
      }
      const media = seen.inside.filter((p) => p.includes("/media/"));
      if (site.pkg.media.length > 0) expect(media.length).toBeGreaterThan(0);
    });

    test("redirects answer 301 on a server that reads the host file", async ({
      page,
    }) => {
      const spec = load();
      const site = await serve(spec);
      const rules = redirectRules(spec);
      expect(rules.length).toBeGreaterThan(0);
      for (const rule of rules) {
        const response = await page.request.get(
          site.server.origin + rule.from,
          {
            maxRedirects: 0,
          },
        );
        expect(response.status(), rule.from).toBe(301);
        const to = rule.to.startsWith("/")
          ? site.server.origin + rule.to
          : rule.to;
        expect(
          new URL(response.headers().location, site.server.origin).href,
          rule.from,
        ).toBe(new URL(to).href);
      }
    });
  });
}

test("a redirect inside the site lands on its page in the browser", async ({
  page,
}) => {
  const spec = fixture("valid-studio");
  const site = await serve(spec);
  const seen = await recordRequests(page, site.server.origin);
  await page.goto(`${site.server.origin}/old-services`);
  await expect(page).toHaveURL(`${site.server.origin}/services/`);
  await expect(page.locator("main")).toBeVisible();
  expect(unexpected(seen.outside, site.contentHosts)).toEqual([]);
});

test("a form posts to its third-party endpoint and nowhere else", async ({
  page,
}) => {
  const site = await serve(fixture("valid-studio"));
  const seen = await recordRequests(page, site.server.origin);
  const posts: { url: string; method: string }[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push({ url: r.url(), method: r.method() });
  });
  await page.goto(`${site.server.origin}/contact/`);
  const form = page.locator("form[action*='formspree.io']");
  await form.getByLabel("Your name").fill("Ada");
  await form.getByLabel("Email").fill("ada@example.com");
  await form.getByLabel("Tell us about the project").fill("A new site.");
  await form.getByLabel("I agree to be contacted").check();
  await form.locator("button[type='submit']").click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].url).toBe("https://formspree.io/f/xnqkbdzr");
  expect(unexpected(seen.outside, site.contentHosts)).toEqual([]);
  expect(seen.outside).toEqual(["formspree.io"]);
});

test("the check catches a request to our own servers", async ({ page }) => {
  const site = await serve(fixture("valid-small"));
  writeFileSync(
    join(site.root, "index.html"),
    '<!doctype html><title>x</title><img src="https://abc.supabase.co/storage/v1/o.png">',
  );
  const seen = await recordRequests(page, site.server.origin);
  await page.goto(`${site.server.origin}/`);
  await page.waitForLoadState("load");
  expect(unexpected(seen.outside, site.contentHosts)).toEqual([
    "abc.supabase.co",
  ]);
});
