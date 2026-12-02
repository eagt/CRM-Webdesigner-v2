import { makeSquareIcon } from "@/crm/questionnaire/logo-browser";
import type { MediaItem } from "@/spec";
import type { MediaHost } from "./media-types";

/**
 * The square copy of the logo used as the browser-tab icon (P3.19). Browsers
 * draw a tab icon square, so a wide logo is fitted inside a 192px square (not
 * squashed), uploaded the way every library file is, and returned as a library
 * item. Never throws: any problem is `{ ok: false }`, and the caller keeps the
 * logo itself as the tab icon.
 */

export const ICON_SIZE = 192;

/** The browser's half, replaceable in tests. */
export interface IconTools {
  /** The logo's file, or `null` when it cannot be fetched (for example a blocked address). */
  fetchFile(url: string): Promise<File | null>;
  /** A square PNG of `size` pixels, or `null`. */
  makeIcon(file: File, size: number): Promise<File | null>;
}

export const browserIconTools: IconTools = {
  async fetchFile(url) {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new File([blob], "logo", { type: blob.type });
  },
  makeIcon: makeSquareIcon,
};

export async function makeLogoIcon(
  host: MediaHost,
  logo: MediaItem,
  id: string,
  tools: IconTools = browserIconTools,
): Promise<{ ok: true; item: MediaItem } | { ok: false }> {
  if (logo.kind !== "image") return { ok: false };
  try {
    const source = await tools.fetchFile(logo.url);
    if (!source) return { ok: false };
    const icon = await tools.makeIcon(source, ICON_SIZE);
    if (!icon) return { ok: false };
    const answer = await host.prepare({
      kind: "image",
      files: [{ name: icon.name, size: icon.size, type: icon.type }],
    });
    if (!answer.ok) return { ok: false };
    const upload = answer.uploads[0];
    if (!upload) return { ok: false };
    if (!(await host.send(upload.signedUrl, icon)).ok) return { ok: false };
    return {
      ok: true,
      item: {
        id,
        kind: "image",
        url: upload.publicUrl,
        alt: logo.alt,
        width: ICON_SIZE,
        height: ICON_SIZE,
      },
    };
  } catch {
    return { ok: false };
  }
}
