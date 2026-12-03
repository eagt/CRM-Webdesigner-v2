import type { Resolver } from "@/scrape";

/**
 * Test doubles for the network (P7.8): a fake `fetch` that answers from a
 * table and a fake DNS resolver. No test touches the network.
 */

/** A public address (outside every blocked range) for names in tests. */
export const PUBLIC_IP = "93.184.215.14";

/** Every name resolves to one public address. */
export const publicResolver: Resolver = async () => [PUBLIC_IP];

/** Names resolve from the table; a name not in it has no address. */
export function fakeResolver(table: Record<string, string[] | Error>) {
  const calls: string[] = [];
  const resolve: Resolver = async (hostname) => {
    calls.push(hostname);
    const answer = table[hostname];
    if (answer instanceof Error) throw answer;
    return answer ?? [];
  };
  return { resolve, calls };
}

export type FakeRoute =
  | {
      status?: number;
      type?: string;
      body?: string | Uint8Array<ArrayBuffer>;
      location?: string;
    }
  | Error;

/** A fake `fetch` that answers from a table of exact addresses; anything else is a 404. */
export function routeFetch(routes: Record<string, FakeRoute>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    const route = routes[url];
    if (route instanceof Error) throw route;
    if (!route) return new Response("not found", { status: 404 });
    const headers = new Headers();
    if (route.type !== undefined) headers.set("content-type", route.type);
    if (route.location !== undefined) headers.set("location", route.location);
    return new Response(route.body ?? null, {
      status: route.status ?? 200,
      headers,
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}
