import { devPreviewsEnabled } from "@/app/dev-previews";
import type { ImportAgainState } from "@/crm/site-import/ImportAgainScreen";
import type { ImportScreenState } from "@/crm/site-import/ImportScreen";
import { FAILURE, NOTES } from "@/crm/site-import/strings";
import type { SiteExtract } from "@/scrape";
import { IMPORT_PREVIEW_STATES } from "../site-import/states";

/**
 * The import screen's states as fixed data (P7.10):
 * `/dev/import-screen/<state>`, for the screenshot tests. Nothing here is
 * real: no site was read, no server is called, no AI.
 */

const ADDRESS = "https://fennel.example/";

/** A one-page site with the colours and fonts of the P7.5 preview. */
const SITE: SiteExtract = {
  pages: [
    {
      url: ADDRESS,
      title: "Fennel & Flour",
      description: "A family bakery.",
      language: "en",
      blocks: [
        {
          level: 1,
          heading: "Bread worth getting up for",
          paragraphs: ["Sourdough, pastries and cakes, baked before sunrise."],
          images: [],
          links: [],
        },
      ],
      footer: [],
      contact: { emails: [], phones: [], addresses: [] },
    },
  ],
  navigation: [],
  logo: null,
  ...IMPORT_PREVIEW_STATES.suggested,
};

export const IMPORT_SCREEN_STATES = {
  address: { step: "address", address: "" },
  "address-error": {
    step: "address",
    address: "ftp://fennel.example",
    error: "invalid",
  },
  reading: { step: "reading", address: "fennel.example" },
  "confirm-notes": {
    step: "confirm",
    address: "fennel.example",
    read: {
      ok: true,
      address: ADDRESS,
      site: SITE,
      notes: [
        NOTES.robots(1, "/admin"),
        NOTES.failed(2, "/shop, /blog/2019/a-very-long-address-of-an-old-post"),
      ],
    },
  },
  failed: {
    step: "failed",
    address: "fennel.example",
    failure: FAILURE.needs_javascript,
    retry: { kind: "read", request: { address: "fennel.example" } },
  },
  done: {
    step: "done",
    siteId: "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f",
    version: 1,
    notes: [NOTES.failed(1, "/menu"), NOTES.picturesSkipped(2)],
  },
} satisfies Record<string, ImportScreenState>;

/** P7.11: Import Again, on the same preview route (`again-<state>`). */
export const IMPORT_AGAIN_STATES = {
  "again-ready": { step: "ready" },
  "again-failed": {
    step: "failed",
    failure: FAILURE.conflict,
    retry: { kind: "read" },
  },
  "again-done": {
    step: "done",
    version: 4,
    notes: [NOTES.failed(1, "/menu"), NOTES.picturesKept],
  },
} satisfies Record<string, ImportAgainState>;

/** The stored address the Import Again previews show. */
export const AGAIN_ADDRESS = "http://fennel.example/";

export type ImportAgainPreviewState = keyof typeof IMPORT_AGAIN_STATES;
export type ImportScreenPreviewState =
  keyof typeof IMPORT_SCREEN_STATES | ImportAgainPreviewState;

export function isImportAgainState(
  name: string,
): name is ImportAgainPreviewState {
  return Object.hasOwn(IMPORT_AGAIN_STATES, name);
}

/** `Object.hasOwn`, not `in`: `constructor` is on every object's prototype. */
export function isImportScreenState(
  name: string,
): name is ImportScreenPreviewState {
  return Object.hasOwn(IMPORT_SCREEN_STATES, name) || isImportAgainState(name);
}

/**
 * The pages built at `pnpm build`. Without the flag the one param is a name no
 * state has (Cache Components needs at least one), rendered as a 404.
 */
export function importScreenParams(): { state: string }[] {
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return [
    ...Object.keys(IMPORT_SCREEN_STATES),
    ...Object.keys(IMPORT_AGAIN_STATES),
  ].map((state) => ({ state }));
}
