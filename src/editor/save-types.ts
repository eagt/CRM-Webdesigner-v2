import type { SaveFailure, SaveOutcome } from "@/crm/save-version";
import type { LatestOutcome } from "@/crm/latest-version";
import type {
  CompareOutcome,
  ListOutcome,
  RestoreOutcome,
} from "@/crm/version-history";
import type { SiteSpec } from "@/spec";
import type { DraftStorage } from "./drafts";

export type {
  LatestOutcome,
  SaveFailure,
  SaveOutcome,
  CompareOutcome,
  ListOutcome,
  RestoreOutcome,
};

/** What the editor asks its host to save (P4.7). */
export interface SaveRequest {
  spec: SiteSpec;
  /** The version the team started from; the repository refuses the save if the site has moved on. */
  baseVersion: number;
  /** What changed, 1 to 500 characters. */
  summary: string;
}

/**
 * What the editor needs from its host to show and restore the history (P4.8).
 * Every function returns an outcome and never throws.
 */
export interface HistoryHost {
  /** A page of the history, newest first; `before` is the lowest version already shown. */
  list(request: { before?: number }): Promise<ListOutcome>;
  /** One version's spec and the one before it, for the diff. */
  compare(request: { version: number }): Promise<CompareOutcome>;
  /** Copies `version` to a new version on top of `baseVersion` (refused if the site moved on). */
  restore(request: {
    version: number;
    baseVersion: number;
  }): Promise<RestoreOutcome>;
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
  /** The history (P4.8); absent when this host cannot read it. */
  history?: HistoryHost;
  /**
   * The newest version number of the site (P4.10): read-only and cheap, asked
   * on window focus and on a slow timer. Absent when this host cannot say
   * (the fixture); the save's own version check still protects the data.
   */
  latest?(): Promise<LatestOutcome>;
}
