/**
 * The rewrites that send a custom domain's requests to the host route (P11.3).
 * Pure and free of `@/` imports: `next.config.ts` imports it.
 *
 * Every request whose `Host` is not one of ours is a request for a client's
 * site, so it goes to `/api/live-host/...`, which looks the host up and answers
 * a plain 404 when it is not a verified domain. "Ours" means: the host of
 * `APP_URL`, `localhost`, `127.0.0.1`, and the hosting provider's own
 * addresses (`*.vercel.app`, which also covers preview deployments). A client
 * domain only reaches the app at all after it was verified and attached to the
 * hosting project, which is what `checkDomainFor` does.
 *
 * Next matches a `has` host value as the regular expression `^value$` against
 * the host without its port. Used as `beforeFiles`, so the rule wins over the
 * CRM's own pages at the same path.
 */

type Rewrite = {
  source: string;
  destination: string;
  has: { type: "host"; value: string }[];
};

/** The hostname of `APP_URL`. (Not `ownHost` from `host.ts`: `next.config.ts` cannot resolve the `@/` alias that file uses.) */
function appHost(env: Record<string, string | undefined>): string | null {
  const raw = env.APP_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function customHostRewrites(
  env: Record<string, string | undefined> = process.env,
): Rewrite[] {
  const own = appHost(env);
  const ours = [
    ...(own ? [escape(own)] : []),
    "localhost",
    "127\\.0\\.0\\.1",
    ".+\\.vercel\\.app",
  ];
  const has = [
    { type: "host" as const, value: `(?!(?:${ours.join("|")})$).+` },
  ];
  return [
    { source: "/", destination: "/api/live-host", has },
    { source: "/:path+", destination: "/api/live-host/:path+", has },
  ];
}
