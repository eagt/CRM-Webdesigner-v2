import type {
  FailureCode,
  GenerationOutcome,
  GenerationRequest,
  SiteView,
} from "./types";

/**
 * The generation screen's state (P3.6) as a pure reducer, so every transition
 * is tested without a browser. Four phases:
 *
 * - `idle`: the answers are complete and nothing was asked yet.
 * - `working`: one request is out. A second `start` is ignored (a double click
 *   cannot spend twice), and only the answer to THIS request is accepted.
 * - `error`: the request failed. `site` is the saved site when there is one.
 * - `done`: a site is saved. From here the person can write one section or the
 *   whole site again.
 *
 * `site` is carried through `working` and `error` so that a failed rewrite
 * never loses the site the person was looking at.
 */

export type FlowState =
  | { phase: "idle" }
  | { phase: "working"; request: GenerationRequest; site?: SiteView }
  | {
      phase: "error";
      request: GenerationRequest;
      code: FailureCode;
      site?: SiteView;
    }
  | {
      phase: "done";
      /** What was just done; absent when the person came back to the site after a failure. */
      did?: GenerationRequest["kind"];
      site: SiteView;
      warnings: string[];
    };

export type FlowAction =
  | { type: "start"; request: GenerationRequest }
  | { type: "finished"; outcome: GenerationOutcome }
  /** From an error that has a saved site: go back to looking at it. */
  | { type: "showSite" }
  /** From an error with no saved site: back to the start. */
  | { type: "reset" };

export const INITIAL_STATE: FlowState = { phase: "idle" };

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case "start": {
      if (state.phase === "working") return state;
      const site =
        state.phase === "done" || state.phase === "error"
          ? state.site
          : undefined;
      return {
        phase: "working",
        request: action.request,
        ...(site ? { site } : {}),
      };
    }
    case "finished": {
      if (state.phase !== "working") return state;
      const { outcome } = action;
      if (outcome.ok) {
        return {
          phase: "done",
          did: outcome.did,
          site: outcome.site,
          warnings: outcome.warnings,
        };
      }
      const site = outcome.site ?? state.site;
      return {
        phase: "error",
        request: state.request,
        code: outcome.code,
        ...(site ? { site } : {}),
      };
    }
    case "showSite":
      return state.phase === "error" && state.site
        ? { phase: "done", site: state.site, warnings: [] }
        : state;
    case "reset":
      return state.phase === "error" && !state.site ? INITIAL_STATE : state;
  }
}

/** Failures where asking the same thing again can work (the AI may answer next time, the key may be set by then). */
const RETRYABLE: Record<FailureCode, boolean> = {
  not_signed_in: true,
  // It works once a company exists, which can be made in another tab.
  no_company: true,
  no_company_client: true,
  // Asking again as the same person is refused again.
  not_allowed: false,
  ai_not_set_up: true,
  invalid_request: false,
  not_found: false,
  section_not_found: false,
  no_answers: false,
  conflict: false,
  // A limit does not lift until its window has passed, so a retry now would
  // only be refused again. A request that is still running will finish.
  limit_month: false,
  limit_day: false,
  limit_site: false,
  busy: true,
  api_error: true,
  timeout: true,
  no_output: true,
  truncated: true,
  invalid_output: true,
  unreadable: false,
  save_failed: true,
  unexpected: true,
  no_response: true,
};

/**
 * What "Try Again" sends, or `null` when asking again cannot help (a conflict
 * needs a look at the newer version first). A first write that failed after the
 * answers were saved retries as "write the whole site again" on that site, so a
 * retry never makes a second site.
 */
export function retryRequest(
  state: Extract<FlowState, { phase: "error" }>,
): GenerationRequest | null {
  if (!RETRYABLE[state.code]) return null;
  if (state.request.kind === "create" && state.site) {
    return {
      kind: "all",
      siteId: state.site.siteId,
      baseVersion: state.site.version,
    };
  }
  return state.request;
}

/** The request for a rewrite from a saved site (the version it was looked at). */
export const rewriteSite = (site: SiteView): GenerationRequest => ({
  kind: "all",
  siteId: site.siteId,
  baseVersion: site.version,
});

export const rewriteSection = (
  site: SiteView,
  sectionId: string,
): GenerationRequest => ({
  kind: "section",
  siteId: site.siteId,
  baseVersion: site.version,
  sectionId,
});

/** The request that puts the answers' social links in the footer menu. */
export const updateFooter = (site: SiteView): GenerationRequest => ({
  kind: "footer",
  siteId: site.siteId,
  baseVersion: site.version,
});

/** The request that puts the answers' photos in the home page gallery (no AI, no file removed). */
export const updatePhotosRequest = (site: SiteView): GenerationRequest => ({
  kind: "photos",
  siteId: site.siteId,
  baseVersion: site.version,
});

/** The request that puts the answers' customer reviews in the reviews section (no AI). */
export const updateReviewsRequest = (site: SiteView): GenerationRequest => ({
  kind: "reviews",
  siteId: site.siteId,
  baseVersion: site.version,
});
