import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextApiRequest, NextApiResponse } from "next";
import { describe, expect, it } from "vitest";
import {
  LIVE_FONTS_BASE,
  liveFontCss,
  liveFontFile,
  liveFontLicence,
  serveLiveFont,
} from "@/crm/live-fonts";
import { servePublicPage } from "@/crm/public-site";
import type { FontFetcher } from "@/export/fonts";
import type { SiteSpec } from "@/spec";

// X.33: a visitor's browser never calls Google on /live. The page names
// same-origin stylesheets; our server reads Google through the export's
// FontFetcher and its checks. No network: the fetcher is a mock.

const SITE = "5b0e6f1a-3c1d-4a53-9d0a-0f3a8f4f7a11";
const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;

const GSTATIC = "https://fonts.gstatic.com/s/inter/v18/a.woff2";
const WOFF2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3, 4]);
const FACE = (url = GSTATIC) =>
  `/* latin */\n@font-face {\n  font-family: 'Inter';\n  font-style: normal;\n  font-weight: 400;\n  font-display: swap;\n  src: url(${url}) format('woff2');\n  unicode-range: U+0000-00FF;\n}\n`;

function fetcher(over: Partial<FontFetcher> = {}) {
  const calls: string[] = [];
  const f: FontFetcher = {
    css: async (url) => {
      calls.push(url);
      return FACE();
    },
    file: async (url) => {
      calls.push(url);
      return WOFF2;
    },
    licence: async () => "SIL Open Font License",
    ...over,
  };
  return { f, calls };
}

describe("the served page", () => {
  const html = servePublicPage(studio, SITE, "", { sectionCss: [] }) as string;

  it("holds no address of Google Fonts", () => {
    expect(html).not.toMatch(/fonts\.googleapis\.com/);
    expect(html).not.toMatch(/fonts\.gstatic\.com/);
  });

  it("links one same-origin stylesheet per curated family it uses", () => {
    expect(html).toContain(`href="${LIVE_FONTS_BASE}/space-grotesk.css"`);
    expect(html).toContain(`href="${LIVE_FONTS_BASE}/inter.css"`);
    expect(html).not.toMatch(/href="https?:\/\/[^"]*\.css"/);
  });
});

describe("liveFontCss", () => {
  it("writes @font-face rules whose files are same-origin", async () => {
    const { f } = fetcher();
    const css = await liveFontCss("inter", f);
    expect(css).toContain('font-family:"Inter"');
    expect(css).toContain(
      `url("${LIVE_FONTS_BASE}/inter/inter-latin-400-normal.woff2")`,
    );
    expect(css).not.toMatch(/gstatic|googleapis/);
  });

  it("returns null for a family that is not curated (no request is made)", async () => {
    const { f, calls } = fetcher();
    expect(await liveFontCss("comic-sans", f)).toBeNull();
    expect(await liveFontCss("../etc/passwd", f)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("refuses a hostile stylesheet reply", async () => {
    const { f } = fetcher({
      css: async () =>
        "@font-face{font-family:x;font-style:normal;font-weight:400;src:url(https://evil.example/a.woff2) format('woff2')}",
    });
    await expect(liveFontCss("inter", f)).rejects.toThrow();
    const { f: g } = fetcher({
      css: async () => FACE() + "@import url(https://evil.example/x.css);",
    });
    // Anything outside the @font-face grammar is dropped, never copied through.
    expect(await liveFontCss("inter", g)).not.toMatch(/evil/);
  });

  it("refuses an oversized stylesheet reply", async () => {
    const { f } = fetcher({ css: async () => FACE() + " ".repeat(300_000) });
    await expect(liveFontCss("inter", f)).rejects.toThrow(/too large/i);
  });
});

describe("liveFontFile", () => {
  it("returns the woff2 bytes of a named face", async () => {
    const { f, calls } = fetcher();
    expect(await liveFontFile("inter", "inter-latin-400-normal", f)).toEqual(
      WOFF2,
    );
    expect(calls).toContain(GSTATIC);
  });

  it("returns null for a name the stylesheet does not list", async () => {
    const { f } = fetcher();
    expect(await liveFontFile("inter", "inter-latin-900-normal", f)).toBeNull();
    expect(await liveFontFile("inter", "../x", f)).toBeNull();
    expect(await liveFontFile("nope", "inter-latin-400-normal", f)).toBeNull();
  });

  it("refuses bytes that are not woff2", async () => {
    const { f } = fetcher({
      file: async () => new Uint8Array([1, 2, 3, 4, 5]),
    });
    await expect(
      liveFontFile("inter", "inter-latin-400-normal", f),
    ).rejects.toThrow(/woff2/);
  });

  it("refuses an oversized file", async () => {
    const big = new Uint8Array(3 * 1024 * 1024);
    big.set(WOFF2);
    const { f } = fetcher({ file: async () => big });
    await expect(
      liveFontFile("inter", "inter-latin-400-normal", f),
    ).rejects.toThrow(/too large/i);
  });
});

describe("the licence (the OFL asks for it to travel with the font)", () => {
  it("is served beside the files, and the stylesheet points to it", async () => {
    const { f } = fetcher();
    expect(await liveFontLicence("inter", f)).toContain(
      "SIL Open Font License",
    );
    expect(await liveFontCss("inter", f)).toContain(
      `${LIVE_FONTS_BASE}/inter/OFL.txt`,
    );
    expect(await liveFontLicence("nope", f)).toBeNull();
  });

  it("refuses a licence text that is not the OFL", async () => {
    const { f } = fetcher({ licence: async () => "all rights reserved" });
    await expect(liveFontLicence("inter", f)).rejects.toThrow(/Open Font/);
  });

  it("is served as text/plain at /site-fonts/<family>/OFL.txt", async () => {
    const { f } = fetcher();
    const out = { status: 0, headers: {} as Record<string, string> };
    const r = {
      setHeader: (k: string, v: string) => void (out.headers[k] = v),
      status(n: number) {
        out.status = n;
        return r;
      },
      send: () => r,
    } as unknown as NextApiResponse;
    await serveLiveFont(
      { method: "GET" } as NextApiRequest,
      r,
      ["inter", "OFL.txt"],
      {
        fetcher: f,
        env: { PUBLIC_SITES_ENABLED: "true" },
      },
    );
    expect(out.status).toBe(200);
    expect(out.headers["Content-Type"]).toMatch(/^text\/plain/);
  });
});

describe("serveLiveFont (the route)", () => {
  function res() {
    const out = {
      status: 0,
      headers: {} as Record<string, string>,
      body: undefined as unknown,
    };
    const r = {
      setHeader: (k: string, v: string) => void (out.headers[k] = v),
      status(n: number) {
        out.status = n;
        return r;
      },
      send(b: unknown) {
        out.body = b;
        return r;
      },
    } as unknown as NextApiResponse;
    return { r, out };
  }
  const req = (method = "GET") => ({ method }) as NextApiRequest;
  const on = { PUBLIC_SITES_ENABLED: "true" };

  it("is a plain 404 while public sites are off", async () => {
    const { f, calls } = fetcher();
    const { r, out } = res();
    await serveLiveFont(req(), r, ["inter.css"], { fetcher: f, env: {} });
    expect(out.status).toBe(404);
    expect(out.headers["Cache-Control"]).toBe("no-store");
    expect(calls).toEqual([]);
  });

  it("serves a stylesheet as text/css with a CDN cache", async () => {
    const { f } = fetcher();
    const { r, out } = res();
    await serveLiveFont(req(), r, ["inter.css"], { fetcher: f, env: on });
    expect(out.status).toBe(200);
    expect(out.headers["Content-Type"]).toMatch(/^text\/css/);
    expect(out.headers["Cache-Control"]).toMatch(/s-maxage=\d{5,}/);
    expect(out.headers["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("serves a file as font/woff2", async () => {
    const { f } = fetcher();
    const { r, out } = res();
    await serveLiveFont(req(), r, ["inter", "inter-latin-400-normal.woff2"], {
      fetcher: f,
      env: on,
    });
    expect(out.status).toBe(200);
    expect(out.headers["Content-Type"]).toBe("font/woff2");
    expect(Buffer.from(out.body as Buffer)).toEqual(Buffer.from(WOFF2));
  });

  it("answers 404 for anything else, and 502 (never cached) when Google's reply is refused", async () => {
    const { f } = fetcher({
      file: async () => new Uint8Array([1, 2, 3, 4, 5]),
    });
    for (const segs of [
      [],
      ["x"],
      ["a", "b", "c"],
      ["inter.txt"],
      ["nope.css"],
    ]) {
      const { r, out } = res();
      await serveLiveFont(req(), r, segs, { fetcher: f, env: on });
      expect(out.status).toBe(404);
    }
    const { r, out } = res();
    await serveLiveFont(req(), r, ["inter", "inter-latin-400-normal.woff2"], {
      fetcher: f,
      env: on,
    });
    expect(out.status).toBe(502);
    expect(out.headers["Cache-Control"]).toBe("no-store");
  });

  it("answers 405 to a method other than GET or HEAD", async () => {
    const { f } = fetcher();
    const { r, out } = res();
    await serveLiveFont(req("POST"), r, ["inter.css"], { fetcher: f, env: on });
    expect(out.status).toBe(405);
  });
});

describe("a custom domain's own /site-fonts (X.33)", () => {
  it("goes to the fonts handler, not the site lookup", async () => {
    const { vi } = await import("vitest");
    vi.stubEnv("PUBLIC_SITES_ENABLED", "true");
    try {
      const { servePublicRequest } = await import("@/crm/public-site-route");
      const out = { status: 0, headers: {} as Record<string, string> };
      const r = {
        setHeader: (k: string, v: string) => void (out.headers[k] = v),
        status(n: number) {
          out.status = n;
          return r;
        },
        send: () => r,
      } as unknown as NextApiResponse;
      // An unknown family is a 404 from the fonts handler, with no database and no network.
      await servePublicRequest(
        {
          method: "GET",
          url: "/site-fonts/nope.css",
          headers: { host: "client.example" },
          query: {},
        } as unknown as NextApiRequest,
        r,
        "host",
      );
      expect(out.status).toBe(404);
      expect(out.headers["Cache-Control"]).toBe("no-store");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
