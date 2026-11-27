import {
  sectionVariants,
  siteSpecSchema,
  type Section,
  type SectionType,
  type SiteSpec,
} from "@/spec";
import {
  isLibraryType,
  starterSection,
  type LibraryType,
} from "./section-starter";

/**
 * The edits of P4.2, as pure functions: spec in, new spec out. Nothing is
 * mutated, nothing is saved (P4.7 owns saving, history and undo), and every
 * result is parsed with `siteSpecSchema`, so an edit can never produce a spec
 * the rest of the system would refuse. There is no delete: clients can never
 * delete content, and P4.2 does not add one.
 *
 * **Order and footers.** The renderer draws every footer section after
 * `<main>`, whatever its place in the list (`planPage`). So that the list
 * means what the page shows, every edit here leaves a page with its footers
 * last: the order of a page is "all the other sections, then the footers",
 * each group in list order. A section dropped below a footer lands at the end
 * of the others; a footer cannot be moved above another kind of section (the
 * edit is refused). A page has at most one footer from the library (two would
 * be two `contentinfo` landmarks).
 */

export type EditRefusal =
  | "unknown-page"
  | "unknown-section"
  | "out-of-range"
  | "unchanged"
  | "footer-last"
  | "one-footer"
  | "not-in-library"
  | "unknown-variant"
  | "invalid";

export type EditResult<Extra = object> =
  ({ ok: true; spec: SiteSpec } & Extra) | { ok: false; reason: EditRefusal };

const refuse = (reason: EditRefusal): { ok: false; reason: EditRefusal } => ({
  ok: false,
  reason,
});

const isFooter = (section: Pick<Section, "type">) => section.type === "footer";

/** The sections as the page draws them: the others, then the footers. */
function drawnOrder<T extends Pick<Section, "type">>(sections: T[]): T[] {
  return [
    ...sections.filter((section) => !isFooter(section)),
    ...sections.filter(isFooter),
  ];
}

/** `spec` with one page's sections replaced, checked against the schema. */
function withSections(
  spec: SiteSpec,
  pageId: string,
  sections: unknown[],
): SiteSpec | null {
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    pages: spec.pages.map((page) =>
      page.id === pageId ? { ...page, sections } : page,
    ),
  });
  return parsed.success ? parsed.data : null;
}

/**
 * Where the section ends up if it is moved to `toIndex` (its place in the
 * list after the move): the list after the move, or a refusal. No schema
 * work, so the interface can ask for every row on every render.
 */
function reordered(
  sections: readonly Section[],
  sectionId: string,
  toIndex: number,
): { list: Section[]; index: number } | EditRefusal {
  const from = sections.findIndex((section) => section.id === sectionId);
  if (from === -1) return "unknown-section";
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= sections.length) {
    return "out-of-range";
  }
  const moved = sections[from];
  const without = sections.filter((_, index) => index !== from);
  const list = drawnOrder([
    ...without.slice(0, toIndex),
    moved,
    ...without.slice(toIndex),
  ]);
  const index = list.findIndex((section) => section.id === sectionId);
  if (list.every((section, i) => section === sections[i])) {
    // The footers stay last: a footer moved above another kind of section
    // would not move, and neither would a section moved below the footers
    // from the end of the others. Say which of the two it was.
    return isFooter(moved) && toIndex < from ? "footer-last" : "unchanged";
  }
  return { list, index };
}

export interface MoveInfo {
  /** The section's position, from 1, after the move. */
  position: number;
  total: number;
}

/**
 * Move a section to `toIndex` (its place in the page's list after the move, from 0).
 * Hidden sections can be moved like any other.
 */
export function moveSection(
  spec: SiteSpec,
  pageId: string,
  sectionId: string,
  toIndex: number,
): EditResult<MoveInfo> {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  if (!page) return refuse("unknown-page");
  const result = reordered(page.sections, sectionId, toIndex);
  if (typeof result === "string") return refuse(result);
  const next = withSections(spec, pageId, result.list);
  if (!next) return refuse("invalid");
  return {
    ok: true,
    spec: next,
    position: result.index + 1,
    total: result.list.length,
  };
}

/** Whether the section can move one place up (`-1`) or down (`1`). */
export function canMoveBy(
  spec: SiteSpec,
  pageId: string,
  sectionId: string,
  step: -1 | 1,
): boolean {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  const from = page?.sections.findIndex((section) => section.id === sectionId);
  if (!page || from === undefined || from === -1) return false;
  return typeof reordered(page.sections, sectionId, from + step) !== "string";
}

/** The first `type-<n>` id (n from 1) no section of the spec has. */
export function newSectionId(spec: SiteSpec, type: SectionType): string {
  const taken = new Set(
    spec.pages.flatMap((page) => page.sections.map((section) => section.id)),
  );
  let n = 1;
  while (taken.has(`${type}-${n}`)) n += 1;
  return `${type}-${n}`;
}

/** Whether the library may add `type` to this page (a page has one footer). */
export function canAdd(
  spec: SiteSpec,
  pageId: string,
  type: LibraryType,
): boolean {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  if (!page) return false;
  return type !== "footer" || !page.sections.some(isFooter);
}

export interface AddInfo {
  sectionId: string;
  position: number;
  total: number;
}

/**
 * Add a section of `type` with its starter content and first variant. It goes
 * after `afterSectionId` when that is a section of the page (and the new one
 * is not a footer), otherwise at the end of the page's sections, before the footer.
 */
export function addSection(
  spec: SiteSpec,
  pageId: string,
  type: string,
  afterSectionId: string | null = null,
): EditResult<AddInfo> {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  if (!page) return refuse("unknown-page");
  if (!isLibraryType(type)) return refuse("not-in-library");
  if (!canAdd(spec, pageId, type)) return refuse("one-footer");

  const id = newSectionId(spec, type);
  const created = starterSection(
    type,
    id,
    sectionVariants[type][0],
    spec.meta.name,
  );
  const after = page.sections.findIndex(
    (section) => section.id === afterSectionId,
  );
  const at = after === -1 ? page.sections.length : after + 1;
  const list = drawnOrder([
    ...page.sections.slice(0, at),
    created as Section,
    ...page.sections.slice(at),
  ]);
  const next = withSections(spec, pageId, list);
  if (!next) return refuse("invalid");
  return {
    ok: true,
    spec: next,
    sectionId: id,
    position: list.findIndex((section) => section.id === id) + 1,
    total: list.length,
  };
}

/**
 * Change a section's variant. The content, media, visibility and anchor are
 * kept; the variant must be one the section's type allows.
 */
export function changeVariant(
  spec: SiteSpec,
  sectionId: string,
  variant: string,
): EditResult<{ variant: string }> {
  const page = spec.pages.find((candidate) =>
    candidate.sections.some((section) => section.id === sectionId),
  );
  const section = page?.sections.find(
    (candidate) => candidate.id === sectionId,
  );
  if (!page || !section) return refuse("unknown-section");
  const allowed: readonly string[] = sectionVariants[section.type];
  if (!allowed.includes(variant)) return refuse("unknown-variant");
  if (section.variant === variant) return refuse("unchanged");
  const next = withSections(
    spec,
    page.id,
    page.sections.map((candidate) =>
      candidate.id === sectionId ? { ...candidate, variant } : candidate,
    ),
  );
  if (!next) return refuse("invalid");
  return { ok: true, spec: next, variant };
}
