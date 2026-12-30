import { describe, expect, it } from "vitest";
import { GOOGLE_FONTS_REPO_REF, httpFontFetcher } from "@/export/fonts-fetch";

// The free adapter of `FontFetcher` (P9.10), with a fake `fetch`: no network.

const CSS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap";

function setup(reply: (url: string) => Response = () => new Response("ok")) {
  const seen: { url: string; init?: RequestInit }[] = [];
  const fetcher = httpFontFetcher({
    fetch: async (input, init) => {
      const url = String(input);
      seen.push({ url, init });
      return reply(url);
    },
  });
  return { fetcher, seen };
}

describe("httpFontFetcher", () => {
  it("reads the stylesheet as a modern browser, so woff2 files are offered", async () => {
    const { fetcher, seen } = setup(() => new Response("css"));
    expect(await fetcher.css(CSS)).toBe("css");
    const headers = new Headers(seen[0]!.init?.headers);
    expect(headers.get("user-agent")).toMatch(/Chrome\/\d+/);
    expect(seen[0]!.init?.redirect).toBe("error");
  });

  it("refuses any stylesheet address that is not Google's CSS API", async () => {
    const { fetcher, seen } = setup();
    for (const url of [
      "https://evil.example/css2?family=Inter",
      "http://fonts.googleapis.com/css2?family=Inter",
      "https://fonts.googleapis.com/other?family=Inter",
      "https://fonts.googleapis.com.evil.example/css2?family=Inter",
    ])
      await expect(fetcher.css(url)).rejects.toThrow(/Refused/);
    expect(seen).toEqual([]);
  });

  it("reads files only from fonts.gstatic.com over https", async () => {
    const { fetcher, seen } = setup(() => new Response(new Uint8Array([1, 2])));
    expect(
      await fetcher.file("https://fonts.gstatic.com/s/inter/v1/a.woff2"),
    ).toEqual(new Uint8Array([1, 2]));
    for (const url of [
      "https://evil.example/a.woff2",
      "http://fonts.gstatic.com/a.woff2",
      "https://127.0.0.1/a.woff2",
    ])
      await expect(fetcher.file(url)).rejects.toThrow(/Refused/);
    expect(seen).toHaveLength(1);
  });

  it("reads a curated family's OFL from the pinned google/fonts commit, never an unlisted family", async () => {
    const { fetcher, seen } = setup(() => new Response("OFL text"));
    await fetcher.licence("Source Sans 3");
    expect(seen[0]!.url).toBe(
      `https://raw.githubusercontent.com/google/fonts/${GOOGLE_FONTS_REPO_REF}/ofl/sourcesans3/OFL.txt`,
    );
    expect(GOOGLE_FONTS_REPO_REF).toMatch(/^[0-9a-f]{40}$/);
    await expect(fetcher.licence("../../etc/passwd")).rejects.toThrow(
      /Refused/,
    );
    expect(seen).toHaveLength(1);
  });

  it("says which address answered with which status", async () => {
    const { fetcher } = setup(() => new Response("no", { status: 503 }));
    await expect(fetcher.css(CSS)).rejects.toThrow(/503/);
  });
});

describe("httpFontFetcher with a test origin (the e2e: nothing leaves the machine)", () => {
  function local() {
    const seen: string[] = [];
    const fetcher = httpFontFetcher({
      testOrigin: "http://127.0.0.1:3191",
      fetch: async (input) => {
        seen.push(String(input));
        return new Response("ok");
      },
    });
    return { fetcher, seen };
  }

  it("reads all three kinds from the test server, under /fonts-test, after the same checks", async () => {
    const { fetcher, seen } = local();
    await fetcher.css(CSS);
    await fetcher.file("https://fonts.gstatic.com/s/inter/v1/a.woff2");
    await fetcher.licence("Inter");
    expect(seen).toEqual([
      "http://127.0.0.1:3191/fonts-test/css2?family=Inter:wght@400;700&display=swap",
      "http://127.0.0.1:3191/fonts-test/gstatic/s/inter/v1/a.woff2",
      "http://127.0.0.1:3191/fonts-test/ofl/inter/OFL.txt",
    ]);
    await expect(fetcher.css("https://evil.example/css2?x")).rejects.toThrow(
      /Refused/,
    );
    await expect(fetcher.licence("Nope Family")).rejects.toThrow(/Refused/);
    expect(seen).toHaveLength(3);
  });
});

describe("httpFontFetcher size limits (X.33)", () => {
  it("refuses a stylesheet reply over 256 KiB, by header or by bytes", async () => {
    const big = "a".repeat(300_000);
    const { fetcher } = setup(() => new Response(big));
    await expect(fetcher.css(CSS)).rejects.toThrow(/too large/i);
    const { fetcher: byHeader } = setup(
      () => new Response("x", { headers: { "content-length": "999999" } }),
    );
    await expect(byHeader.css(CSS)).rejects.toThrow(/too large/i);
  });

  it("refuses a font file over 2 MiB", async () => {
    const { fetcher } = setup(
      () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)),
    );
    await expect(
      fetcher.file("https://fonts.gstatic.com/s/inter/v1/a.woff2"),
    ).rejects.toThrow(/too large/i);
  });
});
