// Safety net for "no real AI or scraper calls in tests". Any HTTP request to a
// host other than this machine fails loudly. Tests use the mocks in
// tests/mocks instead. Localhost stays open for the local Supabase stack.
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export class ExternalNetworkError extends Error {
  constructor(target: string) {
    super(
      `Blocked external network request to ${target}. Tests must not call ` +
        "real services (Claude API, scraper targets). Use tests/mocks instead.",
    );
    this.name = "ExternalNetworkError";
  }
}

function hostOf(input: string | URL | Request): string {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  try {
    return new URL(raw).hostname;
  } catch {
    return raw; // relative URL or unparseable: treat as non-local and block
  }
}

function assertLocal(host: string, target: string): void {
  if (!LOCAL_HOSTS.has(host)) throw new ExternalNetworkError(target);
}

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input, init) => {
  assertLocal(
    hostOf(input),
    String(input instanceof Request ? input.url : input),
  );
  return realFetch(input, init);
}) as typeof fetch;

function guardRequest(mod: typeof http | typeof https): void {
  const realRequest = mod.request;
  const realGet = mod.get;
  const targetHost = (args: unknown[]): string => {
    const first = args[0];
    if (typeof first === "string" || first instanceof URL) return hostOf(first);
    const opts = first as { hostname?: string; host?: string } | undefined;
    return opts?.hostname ?? opts?.host ?? "localhost";
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- wrapping Node's overloaded request signatures; arguments are passed through unchanged
  mod.request = ((...args: any[]) => {
    assertLocal(targetHost(args), String(targetHost(args)));
    return (realRequest as (...a: unknown[]) => unknown)(...args);
  }) as typeof mod.request;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- as above
  mod.get = ((...args: any[]) => {
    assertLocal(targetHost(args), String(targetHost(args)));
    return (realGet as (...a: unknown[]) => unknown)(...args);
  }) as typeof mod.get;
}

guardRequest(http);
guardRequest(https);
// Make `import { request } from "node:https"` see the guarded functions too.
syncBuiltinESMExports();
