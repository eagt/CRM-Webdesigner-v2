import { migrateSpec, type SiteSpec } from "@/spec";
import { exportMedia } from "./media";
import type { ExportFile } from "./static-site";

/**
 * The data folder of the package (P9.3): the spec and the blog's Markdown,
 * JSON and CSV (P9.4, `blog.ts`). Kept apart from the site's files, so a host
 * that is given the site folder never publishes the spec (it holds drafts,
 * hidden sections, questionnaire answers and the source address).
 */
export const DATA_FOLDER = "data";

/** The full spec, as stored, validated and at the current schema version. */
export const SPEC_JSON_PATH = `${DATA_FOLDER}/spec.json`;

/** Which packaged file holds which library item's media, for a re-import. */
export const MEDIA_FILES_JSON_PATH = `${DATA_FOLDER}/media-files.json`;

/** One packaged media file: its library item, stored address and path in the site folder. */
export interface MediaFileEntry {
  mediaId: string;
  source: string;
  path: string;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/**
 * The package's data files (P9.3), pure and deterministic. `input` goes
 * through `migrateSpec`, so an older spec is written at the current schema
 * version and an invalid one throws. The spec keeps its library addresses as
 * stored (it parses back to an equal spec and imports into the CRM as it
 * is); `media-files.json` maps each copied file to its item and address.
 * Keys follow the schema's order, so the bytes do not depend on the input's.
 */
export function exportSpecFiles(input: unknown): ExportFile[] {
  const spec: SiteSpec = migrateSpec(input);
  const media: MediaFileEntry[] = exportMedia(spec).map(
    ({ mediaId, source, path }) => ({ mediaId, source, path }),
  );
  return [
    { path: SPEC_JSON_PATH, contents: json(spec) },
    { path: MEDIA_FILES_JSON_PATH, contents: json(media) },
  ];
}
