import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { isPreviewState, type PreviewState } from "./states";

/**
 * The state a `/dev/generation/<state>` address names, or a 404 while the
 * previews are off (`ENABLE_DEV_PREVIEWS`, `src/app/dev-previews.ts`) and for a
 * name that is not a state. A 404 raised inside the page arrives after the
 * response has started (status 200 with a "not found" body), so `src/proxy.ts`
 * answers the same cases first, with a real 404 status; this is the second line.
 */
export function requirePreviewState(name: string): PreviewState {
  if (!devPreviewsEnabled() || !isPreviewState(name)) notFound();
  return name;
}
