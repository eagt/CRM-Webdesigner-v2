import { describe, expect, it, vi } from "vitest";
import { httpMediaFetcher } from "@/export/media-fetch";

// P9.2: the free local adapter of the `MediaFetcher` seam. A library path
// (`/media/team.jpg`) is read from `origin`, where the app serves the library;
// an absolute address from the web, with checks so a spec cannot make the
// server fetch from a private network. A fake `fetch`: no request is made.

const ok = (body: string) =>
  new Response(new TextEncoder().encode(body), { status: 200 });
const redirect = (to: string) =>
  new Response(null, { status: 302, headers: { location: to } });

const fetcherWith = (respond: (url: string) => Response) => {
  const fetch = vi.fn(async (url: string | URL | Request) =>
    respond(String(url)),
  );
  return {
    fetch,
    fetcher: httpMediaFetcher({
      origin: "http://localhost:3000",
      fetch: fetch as unknown as typeof globalThis.fetch,
    }),
  };
};

describe("httpMediaFetcher", () => {
  it("reads a library path from the origin", async () => {
    const { fetch, fetcher } = fetcherWith(() => ok("abc"));
    const bytes = await fetcher.fetch("/media/team.jpg");
    expect(new TextDecoder().decode(bytes)).toBe("abc");
    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "http://localhost:3000/media/team.jpg",
    );
  });

  it("reads an absolute address as it is", async () => {
    const { fetch, fetcher } = fetcherWith(() => ok("x"));
    await fetcher.fetch("https://images.casalumi.example/hero.jpg");
    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      "https://images.casalumi.example/hero.jpg",
    );
  });

  it.each([
    "http://127.0.0.1/a.jpg",
    "http://[::1]/a.jpg",
    "http://10.0.0.5/a.jpg",
    "http://localhost:5432/a.jpg",
    "http://printer.local/a.jpg",
    "http://intranet/a.jpg",
    "https://user:pass@images.example/a.jpg",
    "ftp://images.example/a.jpg",
    "file:///etc/passwd",
  ])("refuses %s without a request", async (source) => {
    const { fetch, fetcher } = fetcherWith(() => ok("x"));
    await expect(fetcher.fetch(source)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("allows the origin's own host for an absolute address", async () => {
    const { fetcher } = fetcherWith(() => ok("x"));
    await expect(
      fetcher.fetch("http://localhost:3000/media/a.jpg"),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it("follows a redirect to a public host", async () => {
    const { fetch, fetcher } = fetcherWith((url) =>
      url.includes("old") ? redirect("https://cdn.example/new.jpg") : ok("n"),
    );
    const bytes = await fetcher.fetch("https://images.example/old.jpg");
    expect(new TextDecoder().decode(bytes)).toBe("n");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("refuses a redirect to a private host", async () => {
    const { fetch, fetcher } = fetcherWith(() =>
      redirect("http://169.254.169.254/latest"),
    );
    await expect(
      fetcher.fetch("https://images.example/a.jpg"),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("gives up after too many redirects", async () => {
    const { fetcher } = fetcherWith(() => redirect("https://cdn.example/loop"));
    await expect(fetcher.fetch("https://cdn.example/a.jpg")).rejects.toThrow(
      /redirect/i,
    );
  });

  it("fails on an error status, naming it", async () => {
    const { fetcher } = fetcherWith(
      () => new Response("gone", { status: 404 }),
    );
    await expect(fetcher.fetch("/media/missing.jpg")).rejects.toThrow(/404/);
  });
});
