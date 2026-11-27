import { NextResponse, type NextRequest } from "next/server";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { isPreviewState } from "@/app/(app)/dev/generation/states";

/**
 * Keeps the `/dev/*` preview pages (P3.8) out of everything but a run that
 * asked for them. It answers a real 404 before any page renders, for two
 * reasons the pages cannot cover themselves:
 *
 * - a page that streams cannot change its status once it has started, so a
 *   `notFound()` inside it is a 404 page with status 200;
 * - pages generated at build time are served as built. A build made with
 *   `ENABLE_DEV_PREVIEWS=true` and served without it would still show them;
 *   this runs on every request and reads the flag at serve time.
 *
 * It does only this: no sign-in, no redirects, nothing for any other address
 * (`config.matcher`). Sign-in is P5.1.
 */
export function proxy(request: NextRequest) {
  if (devPreviewsEnabled() && knownPreview(request.nextUrl.pathname)) {
    return NextResponse.next();
  }
  // An address no route has, so the app's own 404 page is shown with status 404.
  return NextResponse.rewrite(new URL("/dev/not-found", request.url), {
    status: 404,
  });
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

export const config = { matcher: "/dev/:path*" };
