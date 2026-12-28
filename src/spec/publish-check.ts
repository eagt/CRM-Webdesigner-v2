import { checkContrast } from "./contrast";
import type { SiteSpec } from "./schema";

/**
 * The pre-publish gate (P11.1). Pure: it reads a spec and lists what a person
 * should know before the site goes live. The server runs the blocking half on
 * every move to `published` (`src/crm/save-permission.ts`), so a hidden button
 * is never the only wall; the editor shows the whole list.
 *
 * A finding **blocks** when publishing would put something broken or unfinished
 * in front of the public, and the person can always fix it:
 *
 * - `contrast`: a colour pair of the design that fails WCAG 2.2 AA.
 * - `placeholder`: a visible section still says what a new section starts with.
 * - `alt`: an image whose alt text is only spaces (the schema asks for text,
 *   not for words).
 *
 * It only **warns** when the right answer depends on facts the spec does not
 * hold, or on a choice that is the team's:
 *
 * - `captions`: a video file (ours, or a link to the client's own host) with
 *   no captions. A silent loop legitimately has none, and the spec does not
 *   record "no sound", so this cannot block. YouTube and Vimeo carry their own.
 * - `privacy`: a visible contact form and no page that looks like a privacy
 *   notice (X.13). The notice is the client's own text.
 * - `review`: see `reviewFinding`.
 */
export type PublishCode =
  "contrast" | "placeholder" | "alt" | "captions" | "privacy" | "review";

export interface PublishFinding {
  readonly code: PublishCode;
  readonly severity: "block" | "warn";
  /** Where it is: a page title, a media id, a colour path. */
  readonly where: string;
  /** The facts, for the editor to word: the text, the ratio, the versions. */
  readonly detail: string;
}

/**
 * What a new section starts with (`src/editor/section-starter.ts`): words that
 * tell the team what to write. Compared whole, ignoring case and spacing, so a
 * sentence that merely contains one is not flagged.
 * `tests/editor/starter-placeholders.test.ts` keeps this list in step with the
 * starters. The plain headings ("About us", "Our team") are usable as they are
 * and are not here.
 */
export const PLACEHOLDER_TEXTS: readonly string[] = [
  "Your main heading",
  "Say in one sentence what you offer.",
  "Tell visitors who you are and what you stand for.",
  "First service",
  "Describe what it is and who it is for.",
  "First feature",
  "Say what it does for the people who use it.",
  "Add a few words a happy customer said about you.",
  "Their name",
  "Write a question people often ask?",
  "Answer it in a sentence or two.",
  "First plan",
  "Say what is included",
  "What they do",
  "A section of your own",
  "Build it from headings, text, images, buttons and columns.",
  "Add your address here.",
];

const normal = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
const PLACEHOLDER_SET = new Map(PLACEHOLDER_TEXTS.map((t) => [normal(t), t]));

function placeholdersIn(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    const hit = PLACEHOLDER_SET.get(normal(value));
    if (hit) into.add(hit);
  } else if (Array.isArray(value)) {
    for (const v of value) placeholdersIn(v, into);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) placeholdersIn(v, into);
  }
}

const PRIVACY_PAGE = /privacy|data[\s-]?protection|gdpr/i;

/** Everything to know before publishing, blockers first. */
export function publishFindings(spec: SiteSpec): PublishFinding[] {
  const blocks: PublishFinding[] = [];
  const warns: PublishFinding[] = [];

  for (const f of checkContrast(spec.design.tokens.colors).findings) {
    blocks.push({
      code: "contrast",
      severity: "block",
      where: f.path,
      detail: `${f.usage}: ${f.ratio.toFixed(2)}:1, needs ${f.required}:1`,
    });
  }

  for (const page of spec.pages) {
    const seen = new Set<string>();
    for (const section of page.sections) {
      if (section.visible) placeholdersIn(section.content, seen);
    }
    for (const text of seen) {
      blocks.push({
        code: "placeholder",
        severity: "block",
        where: page.title,
        detail: text,
      });
    }
  }

  for (const item of spec.mediaLibrary) {
    if (item.kind === "image" && item.alt.trim() === "") {
      blocks.push({
        code: "alt",
        severity: "block",
        where: item.id,
        detail: item.url,
      });
    }
    if (
      item.kind === "video" &&
      (item.source.type === "upload" || item.source.type === "url") &&
      !item.captions?.length
    ) {
      warns.push({
        code: "captions",
        severity: "warn",
        where: item.id,
        detail: item.title,
      });
    }
  }

  const hasContactForm = spec.pages.some((page) =>
    page.sections.some(
      (s) =>
        s.visible &&
        s.type === "contact" &&
        (s.content as { formId?: string }).formId !== undefined,
    ),
  );
  const hasPrivacyPage = spec.pages.some(
    (p) => PRIVACY_PAGE.test(p.title) || PRIVACY_PAGE.test(p.slug),
  );
  if (hasContactForm && !hasPrivacyPage) {
    warns.push({
      code: "privacy",
      severity: "warn",
      where: spec.meta.name,
      detail: "",
    });
  }
  return [...blocks, ...warns];
}

/** Only the findings that stop a publish. */
export function publishBlockers(spec: SiteSpec): PublishFinding[] {
  return publishFindings(spec).filter((f) => f.severity === "block");
}

/**
 * The review is optional (a site may go from draft straight to published, as
 * P11.7 allows), so no review is no finding. A warning when a review exists
 * and does not cover what goes live: the approval is of an older version, or
 * changes are still asked for on this one.
 */
export function reviewFinding(input: {
  /** The version that would go live. */
  version: number;
  /** The newest version a client approved, or `null`. */
  approvedVersion: number | null;
  /** The latest review step on `version` asks for changes. */
  changesRequested: boolean;
}): PublishFinding | null {
  const where = `version ${input.version}`;
  if (input.changesRequested) {
    return {
      code: "review",
      severity: "warn",
      where,
      detail: `Changes are still asked for on version ${input.version}.`,
    };
  }
  if (
    input.approvedVersion !== null &&
    input.approvedVersion !== input.version
  ) {
    return {
      code: "review",
      severity: "warn",
      where,
      detail: `The approved version is ${input.approvedVersion}; version ${input.version} goes live.`,
    };
  }
  return null;
}
