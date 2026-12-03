import { describe, expect, it } from "vitest";
import {
  DEFAULT_PICTURE_MAX_BYTES,
  DEFAULT_PICTURE_TIMEOUT_MS,
  fetchPicture,
  imageSize,
  PICTURE_TYPES,
  SCRAPER_USER_AGENT,
  ScrapeError,
} from "@/scrape";
import { fakeResolver, publicResolver } from "./net";
import {
  avif,
  gif,
  jpeg,
  png,
  svg,
  webpLossless,
  webpLossy,
  webpVp8x,
} from "./image-bytes";

// P7.4: fetching a picture of the source site. A third-party address, so the
// scraper's limits hold: http(s) only, a size and a time cap, images only by
// content type (and by the bytes themselves). Every request goes to a fake
// `fetch`; the pictures are synthetic (tests/scrape/image-bytes.ts).

type Route =
  | {
      status?: number;
      type?: string;
      body: Uint8Array<ArrayBuffer> | string;
      location?: string;
      length?: string;
    }
  | Error;

function fakeFetch(routes: Record<string, Route>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    const route = routes[url];
    if (route instanceof Error) throw route;
    if (!route) return new Response("not found", { status: 404 });
    const headers: Record<string, string> = {};
    if (route.type !== undefined) headers["content-type"] = route.type;
    if (route.length !== undefined) headers["content-length"] = route.length;
    if (route.location !== undefined) headers["location"] = route.location;
    const response = new Response(route.body, {
      status: route.status ?? 200,
      headers,
    });
    return response;
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

async function failure(promise: Promise<unknown>): Promise<ScrapeError> {
  const error = await promise.then(
    () => {
      throw new Error("expected a ScrapeError");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ScrapeError);
  return error as ScrapeError;
}

const SRC = "https://bakery.example/img/loaf.jpg";

describe("imageSize", () => {
  it.each([
    ["PNG", png(640, 480), "image/png"],
    ["GIF", gif(320, 200), "image/gif"],
    ["JPEG", jpeg(1600, 900), "image/jpeg"],
    ["WebP (extended)", webpVp8x(2000, 1000), "image/webp"],
    ["WebP (lossy)", webpLossy(800, 600), "image/webp"],
    ["WebP (lossless)", webpLossless(300, 150), "image/webp"],
    ["AVIF", avif(1200, 800), "image/avif"],
  ])("reads the type and size of a %s from its bytes", (_, bytes, type) => {
    const size = imageSize(bytes);
    expect(size?.type).toBe(type);
    expect(size?.width).toBeGreaterThan(0);
    expect(size?.height).toBeGreaterThan(0);
  });

  it("gives the exact dimensions", () => {
    expect(imageSize(png(640, 480))).toEqual({
      type: "image/png",
      width: 640,
      height: 480,
    });
    expect(imageSize(jpeg(1600, 900))).toMatchObject({
      width: 1600,
      height: 900,
    });
    expect(imageSize(webpVp8x(2000, 1000))).toMatchObject({
      width: 2000,
      height: 1000,
    });
    expect(imageSize(webpLossless(300, 150))).toMatchObject({
      width: 300,
      height: 150,
    });
    expect(imageSize(avif(1200, 800))).toMatchObject({
      width: 1200,
      height: 800,
    });
  });

  it("refuses SVG, HTML, empty, truncated and zero-sized files", () => {
    expect(imageSize(svg())).toBeNull();
    expect(imageSize(new TextEncoder().encode("<html></html>"))).toBeNull();
    expect(imageSize(new Uint8Array())).toBeNull();
    expect(imageSize(png(640, 480).slice(0, 20))).toBeNull();
    expect(imageSize(jpeg(10, 10).slice(0, 12))).toBeNull();
    expect(imageSize(png(0, 480))).toBeNull();
    expect(imageSize(gif(10, 0))).toBeNull();
  });

  it("accepts only the raster types the media library takes", () => {
    expect([...PICTURE_TYPES].sort()).toEqual([
      "image/avif",
      "image/gif",
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
  });
});

describe("fetchPicture", () => {
  it("fetches a picture with the scraper's user agent and returns its bytes, type and size", async () => {
    const bytes = jpeg(1600, 900);
    const { fetch, calls } = fakeFetch({
      [SRC]: { type: "image/jpeg", body: bytes },
    });
    const picture = await fetchPicture(SRC, { resolve: publicResolver, fetch });
    expect(picture).toEqual({
      url: SRC,
      bytes,
      type: "image/jpeg",
      width: 1600,
      height: 900,
    });
    expect(calls).toHaveLength(1);
    const headers = new Headers(calls[0]!.init?.headers);
    expect(headers.get("user-agent")).toBe(SCRAPER_USER_AGENT);
    expect(headers.get("accept")).toMatch(/^image\//);
    expect(calls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("has the scraper's limits by default: 10 s and 5 MB per picture", () => {
    expect(DEFAULT_PICTURE_TIMEOUT_MS).toBe(10_000);
    expect(DEFAULT_PICTURE_MAX_BYTES).toBe(5_000_000);
  });

  it("takes the type from the bytes when the server names another image type", async () => {
    const { fetch } = fakeFetch({
      [SRC]: { type: "image/jpeg", body: png(4, 3) },
    });
    expect(
      await fetchPicture(SRC, { resolve: publicResolver, fetch }),
    ).toMatchObject({
      type: "image/png",
      width: 4,
      height: 3,
    });
  });

  it("keeps the address after redirects", async () => {
    const { fetch } = fakeFetch({
      [SRC]: { status: 301, body: "", location: "https://cdn.example/a.png" },
      "https://cdn.example/a.png": { type: "image/png", body: png(4, 3) },
    });
    expect(
      (await fetchPicture(SRC, { resolve: publicResolver, fetch })).url,
    ).toBe("https://cdn.example/a.png");
  });

  it("goes through the address guard (P7.8): no private address, at the start or after a redirect", async () => {
    const { fetch, calls } = fakeFetch({
      [SRC]: { status: 302, body: "", location: "http://10.0.0.8/a.png" },
    });
    expect(
      (
        await failure(
          fetchPicture("http://192.168.1.4/a.png", {
            resolve: publicResolver,
            fetch,
          }),
        )
      ).kind,
    ).toBe("unsafe-address");
    expect(calls).toHaveLength(0);
    expect(
      (await failure(fetchPicture(SRC, { resolve: publicResolver, fetch })))
        .kind,
    ).toBe("unsafe-address");
    expect(calls.map((c) => c.url)).toEqual([SRC]);
    expect(calls[0]!.init?.redirect).toBe("manual");
    const inside = fakeResolver({ "bakery.example": ["127.0.0.1"] });
    expect(
      (await failure(fetchPicture(SRC, { resolve: inside.resolve, fetch })))
        .kind,
    ).toBe("unsafe-address");
  });

  it.each([
    "ftp://bakery.example/a.png",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "not an address",
  ])("refuses %s before any request", async (address) => {
    const { fetch, calls } = fakeFetch({});
    expect(
      (await failure(fetchPicture(address, { resolve: publicResolver, fetch })))
        .kind,
    ).toBe("invalid-url");
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["an SVG", "image/svg+xml", svg()],
    ["a web page", "text/html; charset=utf-8", "<html></html>"],
    ["no content type", undefined, png(4, 3)],
    ["a PDF", "application/pdf", "%PDF-1.7"],
  ])("refuses %s by its content type", async (_, type, body) => {
    const { fetch } = fakeFetch({
      [SRC]: { ...(type === undefined ? {} : { type }), body },
    });
    expect(
      (await failure(fetchPicture(SRC, { resolve: publicResolver, fetch })))
        .kind,
    ).toBe("not-image");
  });

  it("refuses a file that says it is an image but is not one", async () => {
    const { fetch } = fakeFetch({ [SRC]: { type: "image/png", body: svg() } });
    expect(
      (await failure(fetchPicture(SRC, { resolve: publicResolver, fetch })))
        .kind,
    ).toBe("not-image");
  });

  it("refuses an error status", async () => {
    const { fetch } = fakeFetch({});
    const error = await failure(
      fetchPicture(SRC, { resolve: publicResolver, fetch }),
    );
    expect(error.kind).toBe("http");
    expect(error.status).toBe(404);
  });

  it("refuses a picture over the size limit, by its declared length or while reading", async () => {
    const declared = fakeFetch({
      [SRC]: { type: "image/png", body: png(4, 3), length: "999999999" },
    });
    expect(
      (
        await failure(
          fetchPicture(SRC, { resolve: publicResolver, fetch: declared.fetch }),
        )
      ).kind,
    ).toBe("too-large");

    const read = fakeFetch({
      [SRC]: { type: "image/png", body: png(4, 3, 200) },
    });
    expect(
      (
        await failure(
          fetchPicture(SRC, {
            resolve: publicResolver,
            fetch: read.fetch,
            maxBytes: 100,
          }),
        )
      ).kind,
    ).toBe("too-large");
  });

  it("turns a timeout and a network failure into their kinds", async () => {
    const timeout = Object.assign(new Error("slow"), { name: "TimeoutError" });
    const slow = fakeFetch({ [SRC]: timeout });
    expect(
      (
        await failure(
          fetchPicture(SRC, { resolve: publicResolver, fetch: slow.fetch }),
        )
      ).kind,
    ).toBe("timeout");
    const down = fakeFetch({ [SRC]: new TypeError("fetch failed") });
    expect(
      (
        await failure(
          fetchPicture(SRC, { resolve: publicResolver, fetch: down.fetch }),
        )
      ).kind,
    ).toBe("network");
  });
});
