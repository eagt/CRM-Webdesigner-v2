import { createServer, type Server } from "node:http";
import { TEST_SITE_URL_HEADER } from "../../src/crm/site-import/network";
import {
  ABOUT,
  CONTACT,
  DIRECTORY,
  DIRECTORY_PAGES,
  HOME,
  MENU,
} from "../../tests/ai/scrape-helpers";
import { jpeg, png } from "../../tests/scrape/image-bytes";

/**
 * The site the import e2e reads (P7.10): the synthetic bakery of the P7.3 tests
 * (`tests/ai/scrape-helpers.ts`), served on this machine. The test server has
 * `IMPORT_TEST_SITE_SERVER` set to this address (`playwright.config.ts`), so
 * the importer sends each request here with the address it was for in
 * `x-import-test-url` (`src/crm/site-import/network.ts`). The guard's checks
 * still run on that address, so `fennel.example` must be public-looking and a
 * private address typed in the test is still refused before it gets here.
 *
 * `http://fennel.example/` redirects to `https://www.fennel.example/` (P7.9).
 * `https://northside.example/` is the trades directory (P8.7b).
 * Anything else is a 404 (robots.txt too: no robots.txt allows everything).
 */
export const FAKE_SITE_PORT = 3190;

const WWW = "https://www.fennel.example";

type Route =
  | { status: 301; location: string }
  | { type: string; body: string | Uint8Array };

const ROUTES: Record<string, Route> = {
  "http://fennel.example/": { status: 301, location: `${WWW}/` },
  [`${WWW}/`]: { type: "text/html; charset=utf-8", body: HOME },
  [`${WWW}/about-us`]: { type: "text/html; charset=utf-8", body: ABOUT },
  [`${WWW}/menu`]: { type: "text/html; charset=utf-8", body: MENU },
  [`${WWW}/contact`]: { type: "text/html; charset=utf-8", body: CONTACT },
  [`${WWW}/img/logo.png`]: { type: "image/png", body: png(200, 80) },
  [`${WWW}/img/loaf.jpg`]: { type: "image/jpeg", body: jpeg(1200, 800) },
  [`${WWW}/img/oven.jpg`]: { type: "image/jpeg", body: jpeg(800, 600) },
  // P8.7b: the trades directory, a site with pages of other kinds.
  ...Object.fromEntries(
    Object.entries(DIRECTORY_PAGES).map(([path, body]) => [
      `${DIRECTORY}${path}`,
      { type: "text/html; charset=utf-8", body },
    ]),
  ),
};

export interface FakeSite {
  /** The addresses asked for, in order. */
  requests: string[];
  close(): Promise<void>;
}

export async function startFakeSite(): Promise<FakeSite> {
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    const asked = String(req.headers[TEST_SITE_URL_HEADER] ?? "");
    requests.push(asked);
    const route = ROUTES[asked];
    if (!route) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    } else if ("location" in route) {
      res.writeHead(route.status, { location: route.location });
      res.end();
    } else {
      res.writeHead(200, { "content-type": route.type });
      res.end(route.body);
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(FAKE_SITE_PORT, "127.0.0.1", () => resolve());
  });
  return {
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
