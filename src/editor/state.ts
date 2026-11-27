import type { SiteSpec } from "@/spec";

/**
 * What the team has selected: a page and, optionally, one of its sections.
 * The spec is not part of it (P4.7 adds the draft and its history); every
 * function takes the spec, so a selection that no longer fits it (a page or
 * section that was removed) is repaired instead of trusted.
 */
export interface Selection {
  pageId: string;
  sectionId: string | null;
}

/** The home page (empty slug) when there is one, otherwise the first page. */
export function initialSelection(spec: SiteSpec): Selection {
  const home = spec.pages.find((page) => page.slug === "") ?? spec.pages[0];
  return { pageId: home.id, sectionId: null };
}

/**
 * The selection made valid for this spec: an unknown page becomes the home
 * page, an unknown section (or one on another page) becomes none. Returns the
 * same object when it is already valid, so React does not re-render.
 */
export function reconcile(spec: SiteSpec, selection: Selection): Selection {
  const page = spec.pages.find(
    (candidate) => candidate.id === selection.pageId,
  );
  if (!page) return initialSelection(spec);
  if (
    selection.sectionId !== null &&
    !page.sections.some((section) => section.id === selection.sectionId)
  ) {
    return { pageId: page.id, sectionId: null };
  }
  return selection;
}

/** Select a page. The section selection is cleared (sections belong to one page). */
export function selectPage(
  spec: SiteSpec,
  selection: Selection,
  pageId: string,
): Selection {
  if (!spec.pages.some((page) => page.id === pageId)) {
    return reconcile(spec, selection);
  }
  if (selection.pageId === pageId) return reconcile(spec, selection);
  return { pageId, sectionId: null };
}

/** Select a section of the selected page. An id that is not on it changes nothing. */
export function selectSection(
  spec: SiteSpec,
  selection: Selection,
  sectionId: string,
): Selection {
  const current = reconcile(spec, selection);
  const page = spec.pages.find((candidate) => candidate.id === current.pageId);
  if (!page?.sections.some((section) => section.id === sectionId)) {
    return current;
  }
  return { pageId: current.pageId, sectionId };
}
