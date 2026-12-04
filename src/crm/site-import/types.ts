import type { TokenUsage } from "@/ai";
import type { SiteExtract } from "@/scrape";
import type { ScrapedStyleChoice } from "@/spec";
import type { ImportFailure } from "./report";

/**
 * What the import screen sends and gets back (P7.10). Types only, so the
 * screen can use them in the browser; the server checks every request with
 * the schemas in `run.ts`.
 */

/** Step 1: read the site at this address. */
export interface ReadRequest {
  address: string;
}

export type ReadOutcome =
  | {
      ok: true;
      /** The address as asked, tidied: what step 2 sends back and the spec stores. */
      address: string;
      /** What was read, for the confirm step and for step 2. */
      site: SiteExtract;
      /** The parts of the site that were not read, in plain sentences. */
      notes: string[];
    }
  | { ok: false; failure: ImportFailure };

/** Step 2: write and save the site from what step 1 read and the confirmed style. */
export interface ImportRequest {
  address: string;
  site: SiteExtract;
  style: ScrapedStyleChoice;
}

export type ImportOutcome =
  | {
      ok: true;
      siteId: string;
      version: number;
      /** What the team should check: the mapping's and the pictures' notes. */
      notes: string[];
      usage: TokenUsage;
    }
  | { ok: false; failure: ImportFailure; usage?: TokenUsage };

/** P7.11, step 1 of Import Again: read the site's stored address again. */
export interface ReadAgainRequest {
  siteId: string;
}

export type ReadAgainOutcome = ReadOutcome;

/** P7.11, step 2: write the site again on the version the person saw. */
export interface ImportAgainRequest {
  siteId: string;
  baseVersion: number;
  site: SiteExtract;
}

export type ImportAgainOutcome = ImportOutcome;
