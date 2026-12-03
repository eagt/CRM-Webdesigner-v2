import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { isImportPreviewState, type ImportPreviewState } from "./states";

/**
 * The state a `/dev/site-import/<state>` address names, or a 404 while the
 * previews are off (`ENABLE_DEV_PREVIEWS`) and for a name that is not a state.
 */
export function requireImportPreviewState(name: string): ImportPreviewState {
  if (!devPreviewsEnabled() || !isImportPreviewState(name)) notFound();
  return name;
}
