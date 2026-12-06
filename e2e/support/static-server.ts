import { readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, sep } from "node:path";

/**
 * A plain static file server for the export check (P9.9), written with Node's
 * own `http` (no dependency). It knows nothing about our app: a path is a file
 * or a folder's `index.html`, and the one host file it reads is Netlify's
 * `_redirects` (Cloudflare Pages reads the same format): one rule per line,
 * `from to status`, matched on the exact path as the browser sent it (the
 * export writes no splat or placeholder). That makes it behave as a host
 * that reads one of the files the export ships, which is what P9.5's note asks.
 */

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export interface StaticServer {
  origin: string;
  close(): Promise<void>;
}

/** The rules of a Netlify `_redirects` file: `from`, `to`, `status`. */
export function parseNetlifyRedirects(
  text: string,
): { from: string; to: string; status: number }[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [from, to, status] = line.split(/\s+/);
      return { from, to, status: Number(status ?? 301) };
    });
}

export async function serveStatic(root: string): Promise<StaticServer> {
  let rules: ReturnType<typeof parseNetlifyRedirects> = [];
  try {
    rules = parseNetlifyRedirects(
      readFileSync(join(root, "_redirects"), "utf8"),
    );
  } catch {
    // No host file: no redirects.
  }
  const server: Server = createServer((req, res) => {
    const raw = (req.url ?? "/").split("?")[0];
    // Both slash forms, as Netlify matches them.
    const bare = raw.length > 1 && raw.endsWith("/") ? raw.slice(0, -1) : raw;
    const rule = rules.find((r) => r.from === raw || r.from === bare);
    if (rule) {
      res.writeHead(rule.status, { location: rule.to });
      res.end();
      return;
    }
    let path: string;
    try {
      path = normalize(decodeURIComponent(raw));
    } catch {
      res.writeHead(400).end();
      return;
    }
    let file = join(root, path);
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (statSync(file).isDirectory()) {
        if (!raw.endsWith("/")) {
          res.writeHead(301, { location: `${raw}/` }).end();
          return;
        }
        file = join(file, "index.html");
      }
      const body = readFileSync(file);
      res.writeHead(200, {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not found");
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("The static server has no port");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        // Keep-alive connections of the browser would hold the close open.
        server.closeAllConnections();
      }),
  };
}
