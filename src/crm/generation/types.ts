import { z } from "zod";
import type { SectionType } from "@/spec";
import type { RewriteSummary } from "@/ai/carry-over";
import { submittedAnswersSchema } from "../questionnaire/contact";

/**
 * What goes between the generation screen and the server step (P3.6). Safe to
 * import in the browser: no database, no AI, no secrets. Everything here is
 * plain JSON, because a server action sends and receives it.
 */

/** What the person asks for. Validated again on the server (it is user input). */
export const generationRequestSchema = z.discriminatedUnion("kind", [
  /** Save the answers as version 1, then write the whole site (version 2). */
  z.strictObject({
    kind: z.literal("create"),
    answers: submittedAnswersSchema,
  }),
  /**
   * Save the answers as a site (version 1) and nothing else: no AI, no limit,
   * no key needed (P3.15). The questionnaire sends this when it is finished.
   */
  z.strictObject({
    kind: z.literal("save"),
    answers: submittedAnswersSchema,
  }),
  /**
   * Write the text of a site that has only its saved answers: the first write
   * (version 2), from the stored answers. Like `all`, but it is the first
   * time, so nothing is replaced.
   */
  z.strictObject({
    kind: z.literal("write"),
    siteId: z.uuid(),
    baseVersion: z.number().int().min(1),
  }),
  /** Write the whole site again from the stored answers: a new version. */
  z.strictObject({
    kind: z.literal("all"),
    siteId: z.uuid(),
    baseVersion: z.number().int().min(1),
  }),
  /**
   * Put the social links of the answers in the footer menu: a new version, no AI,
   * nothing else changes (links the team added or changed are kept).
   */
  z.strictObject({
    kind: z.literal("footer"),
    siteId: z.uuid(),
    baseVersion: z.number().int().min(1),
  }),
  /**
   * Put the customer reviews of the answers in the reviews section, word for
   * word: a new version, no AI, nothing else changes (P3.25a). A review the
   * team changed, or a section it deleted or made itself, is kept.
   */
  z.strictObject({
    kind: z.literal("reviews"),
    siteId: z.uuid(),
    baseVersion: z.number().int().min(1),
  }),
  /**
   * Put the photos of the answers in the home page gallery: a new version, no
   * AI, nothing else changes (P3.25c). Only references change; a stored file is
   * never removed. A gallery the team changed, or whose section it deleted, is
   * kept.
   */
  z.strictObject({
    kind: z.literal("photos"),
    siteId: z.uuid(),
    baseVersion: z.number().int().min(1),
  }),
  /** Write the text of one section again: a new version, nothing else changes. */
  z.strictObject({
    kind: z.literal("section"),
    siteId: z.uuid(),
    baseVersion: z.number().int().min(1),
    sectionId: z.string().min(1).max(200),
  }),
]);
export type GenerationRequest = z.infer<typeof generationRequestSchema>;

/** A section the AI can rewrite, as the screen lists it. */
export interface OutlineSection {
  id: string;
  type: SectionType;
}

export interface OutlinePage {
  id: string;
  title: string;
  /** Only the sections the AI writes (hero, about, services, contact). */
  sections: OutlineSection[];
}

/** The saved site as the screen needs to know it: where it is, and what can be rewritten. */
export interface SiteView {
  siteId: string;
  /** The current version: the `baseVersion` of the next request. */
  version: number;
  pages: OutlinePage[];
  /**
   * What writing the whole site again would replace and keep (P4.12), from the
   * stored spec and the plan. Absent for a site with no questionnaire answers.
   */
  rewrite?: RewriteSummary;
}

/**
 * Why a request did not finish. The screen turns each into plain words
 * (`strings.ts`); no technical detail, key or stack trace crosses to the
 * browser.
 */
export const FAILURE_CODES = [
  /** Nobody is signed in, or they belong to no organisation. */
  "not_signed_in",
  /** Signed in, but with no company to write into; may create one (X.7). */
  "no_company",
  /** The same, for a client, who has to ask an administrator. */
  "no_company_client",
  /** The person may not start AI writing here: a client, or a team member not on the company (P5.10). */
  "not_allowed",
  /** `ANTHROPIC_API_KEY` is not set. */
  "ai_not_set_up",
  "invalid_request",
  "not_found",
  /** No such section, or one the AI does not write. */
  "section_not_found",
  /** The site has no questionnaire answers to write from (it came from a URL, or has legacy answers). */
  "no_answers",
  /** Someone saved a newer version first; nothing was written. */
  "conflict",
  // The AI limits (P3.7), checked before any billed call. Nothing was written.
  /** This organisation's AI month is used up (a UTC month). */
  "limit_month",
  /** This organisation's AI day is used up (a UTC day). */
  "limit_day",
  /** This site was written too many times in the last hour. */
  "limit_site",
  /** Another request for this site is still running (another tab, say). */
  "busy",
  // The `AiGenerationError` codes:
  "api_error",
  "timeout",
  "no_output",
  "truncated",
  "invalid_output",
  /** A stored version cannot be read by this version of the app. */
  "unreadable",
  /** The text was written but could not be saved. */
  "save_failed",
  "unexpected",
  /**
   * Made in the browser, never by the server: no answer came back (the
   * connection dropped or the request timed out), so nobody knows whether the
   * site was saved.
   */
  "no_response",
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  calls: number;
}

export type GenerationOutcome =
  | {
      ok: true;
      /** What was done: the site was made, all of it was rewritten, or one section. */
      did: GenerationRequest["kind"];
      site: SiteView;
      /** Things worth telling the person, already in plain words (from the plan). */
      warnings: string[];
      /** Tokens used. Already in the usage log by the time the outcome is returned (P3.7). */
      usage: TokenUsage;
    }
  | {
      ok: false;
      code: FailureCode;
      /**
       * The saved site as it is now, when there is one: after a failed first
       * write it is version 1 (the answers are safe), after a conflict it is
       * the newer version.
       */
      site?: SiteView;
      /**
       * Tokens spent before the failure (they are billed even when the answer
       * is unusable). Logged too (P3.7).
       */
      usage?: TokenUsage;
    };
