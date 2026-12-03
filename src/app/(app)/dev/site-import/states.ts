import { devPreviewsEnabled } from "@/app/dev-previews";
import type { ScrapedStyleInput } from "@/spec";

/**
 * What the scraper could have found, as fixed data, for the confirm step's
 * preview (P7.5): `/dev/site-import/<state>`. Nothing here is real: no site
 * was read, no server is called, no AI.
 */
export const IMPORT_PREVIEW_STATES = {
  /** A theme colour, two other brand colours, an unlisted body font and a listed heading font. */
  suggested: {
    colours: {
      themeColor: "#1d4ed8",
      background: [
        { hex: "#ffffff", count: 40 },
        { hex: "#dc2626", count: 6 },
      ],
      text: [
        { hex: "#1f2937", count: 30 },
        { hex: "#1d4ed8", count: 12 },
      ],
      accent: [{ hex: "#0f766e", count: 3 }],
    },
    fonts: [
      { family: "Open Sans", count: 30, googleFonts: false },
      { family: "Playfair Display", count: 8, googleFonts: true },
    ],
  },
  /** A brand colour too light to read, and a body-only font used for headings. */
  adjusted: {
    colours: {
      background: [
        { hex: "#fffbea", count: 20 },
        { hex: "#facc15", count: 14 },
      ],
      text: [{ hex: "#222222", count: 18 }],
      accent: [{ hex: "#f97316", count: 2 }],
    },
    fonts: [
      { family: "Source Sans 3", count: 22, googleFonts: true },
      { family: "Lato", count: 6, googleFonts: true },
    ],
  },
  /** A site that sets its colours and fonts from JavaScript: nothing to read. */
  "nothing-found": {
    colours: { background: [], text: [], accent: [] },
    fonts: [],
  },
} satisfies Record<string, ScrapedStyleInput>;

export type ImportPreviewState = keyof typeof IMPORT_PREVIEW_STATES;

/** `Object.hasOwn`, not `in`: `constructor` is on every object's prototype. */
export function isImportPreviewState(name: string): name is ImportPreviewState {
  return Object.hasOwn(IMPORT_PREVIEW_STATES, name);
}

/**
 * The pages built at `pnpm build`. Without the flag the one param is a name no
 * state has (Cache Components needs at least one), rendered as a 404.
 */
export function importPreviewParams(): { state: string }[] {
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return Object.keys(IMPORT_PREVIEW_STATES).map((state) => ({ state }));
}
