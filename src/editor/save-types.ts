import type { SaveFailure, SaveOutcome } from "@/crm/save-version";
import type { SiteSpec } from "@/spec";
import type { DraftStorage } from "./drafts";

export type { SaveFailure, SaveOutcome };

/** What the editor asks its host to save (P4.7). */
export interface SaveRequest {
  spec: SiteSpec;
  /** The version the team started from; the repository refuses the save if the site has moved on. */
  baseVersion: number;
  /** What changed, 1 to 500 characters. */
  summary: string;
}

/**
 * What the editor needs from its host to save (P4.7). The editor never
 * reaches a database: the host says how a version is written (a server action
 * today, a signed-in call from P5.1) and where drafts are kept, so a test can
 * use fakes and a host with no repository (the fixture) passes none.
 */
export interface SaveHost {
  siteId: string;
  /** The version the spec the editor was given came from. */
  version: number;
  /** Writes a new version. Never throws. */
  save(request: SaveRequest): Promise<SaveOutcome>;
  /** Where drafts are kept; `null` keeps none. */
  drafts: DraftStorage | null;
}
