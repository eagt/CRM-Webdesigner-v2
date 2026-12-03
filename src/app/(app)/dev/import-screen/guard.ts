import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { isImportScreenState, type ImportScreenPreviewState } from "./states";

/**
 * The state a `/dev/import-screen/<state>` address names, or a 404 while the
 * previews are off (`ENABLE_DEV_PREVIEWS`) and for a name that is not a state.
 */
export function requireImportScreenState(
  name: string,
): ImportScreenPreviewState {
  if (!devPreviewsEnabled() || !isImportScreenState(name)) notFound();
  return name;
}
