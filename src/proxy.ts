import { NextResponse, type NextRequest } from "next/server";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { isPreviewState } from "@/app/(app)/dev/generation/states";
import { refreshSession } from "@/crm/auth/proxy-session";

/**
 * Two jobs, both answered before any page renders:
 *
 * 1. **Sign-in (P5.1).** The signed-in screens (`/questionnaire`, `/sites/*`,
 *    `/invite`, `/account`, `/auth/set-password`) need a session. The proxy
 *    renews an expiring one (a page cannot write cookies) and sends everyone
 *    else to `/sign-in?next=<where they were going>`. `SignedInShell` and the
 *    server actions check again: this is the first line, not the only one.
 * 2. **The `/dev/*` previews (P3.8)** are a real 404 unless
 *    `ENABLE_DEV_PREVIEWS=true`, or for a generation state that does not exist.
 *
 * Why the 404 is here and not in the pages, for two reasons a page cannot cover itself:
 *
 * - a page that streams cannot change its status once it has started, so a
 *   `notFound()` inside it is a 404 page with status 200;
 * - pages generated at build time are served as built. A build made with the
 *   flag and served without it would still show them; this runs on every
 *   request and reads the flag at serve time.
 *
 * Every other address is untouched (`config.matcher`).
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isDevPath(pathname)) {
    if (devPreviewsEnabled() && knownPreview(pathname)) {
      return NextResponse.next();
    }
    // An address no route has, so the app's own 404 page is shown with status 404.
    return NextResponse.rewrite(new URL("/switched-off", request.url), {
      status: 404,
    });
  }

  const { response, signedIn } = await refreshSession(request);
  if (signedIn) return response;
  const signIn = new URL("/sign-in", request.url);
  signIn.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(signIn);
}

function isDevPath(pathname: string): boolean {
  return pathname === "/dev" || pathname.startsWith("/dev/");
}

/** Every `/dev/*` address is fine here, except a generation state that does not exist. */
function knownPreview(pathname: string): boolean {
  const state = /^\/dev\/generation\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (state === undefined) return true;
  try {
    return isPreviewState(decodeURIComponent(state));
  } catch {
    return false; // malformed percent-encoding
  }
}

export const config = {
  matcher: [
    "/dev/:path*",
    "/questionnaire/:path*",
    "/sites/:path*",
    "/invite/:path*",
    "/admin/:path*",
    "/companies/:path*",
    "/account/:path*",
    "/auth/set-password/:path*",
  ],
};
