import { NextResponse, type NextRequest } from "next/server";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { questionnaireEnabled } from "@/app/questionnaire-switch";
import { e2eActorEnabled } from "@/crm/generation/e2e-actor";
import { isPreviewState } from "@/app/(app)/dev/generation/states";

/**
 * Keeps two things out of everything but a run that asked for them. It
 * answers a real 404 before any page renders:
 *
 * - the `/dev/*` preview pages (P3.8), unless `ENABLE_DEV_PREVIEWS=true`;
 * - `/dev/editor/stored/*` (P4.1), the editor on a stored site, also unless the
 *   test actor is on (`e2e-actor.ts`), so it is a real 404 wherever the
 *   actor is off, not a 404 page with status 200;
 * - the `/questionnaire` page (P3.8a, a stopgap until P5.1), unless
 *   `ENABLE_QUESTIONNAIRE=true`.
 *
 * Why here and not in the pages, for two reasons a page cannot cover itself:
 *
 * - a page that streams cannot change its status once it has started, so a
 *   `notFound()` inside it is a 404 page with status 200;
 * - pages generated at build time are served as built. A build made with the
 *   flag and served without it would still show them; this runs on every
 *   request and reads the flag at serve time.
 *
 * It does only this: no sign-in, no redirects, nothing for any other address
 * (`config.matcher`). Sign-in is P5.1, which replaces the questionnaire part.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    isQuestionnairePath(pathname)
      ? questionnaireEnabled()
      : allowedPreview(pathname)
  ) {
    return NextResponse.next();
  }
  // An address no route has, so the app's own 404 page is shown with status 404.
  return NextResponse.rewrite(new URL("/switched-off", request.url), {
    status: 404,
  });
}

function isQuestionnairePath(pathname: string): boolean {
  return (
    pathname === "/questionnaire" || pathname.startsWith("/questionnaire/")
  );
}

/** The flag is on, a generation state is one that exists, and a stored site's editor has its actor. */
function allowedPreview(pathname: string): boolean {
  if (!devPreviewsEnabled() || !knownPreview(pathname)) return false;
  return !isStoredEditorPath(pathname) || e2eActorEnabled();
}

/** The editor on a stored site reads the database, which only the test actor may do. */
function isStoredEditorPath(pathname: string): boolean {
  return (
    pathname === "/dev/editor/stored" ||
    pathname.startsWith("/dev/editor/stored/")
  );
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

export const config = { matcher: ["/dev/:path*", "/questionnaire/:path*"] };
