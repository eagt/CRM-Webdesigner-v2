import { externalTargetSchema } from "@/spec/primitives";
import {
  siteSpecSchema,
  type MediaItem,
  type Page,
  type SiteSpec,
} from "@/spec";
import type { EditRefusal } from "./transforms";

/**
 * Navigation and SEO edits of P4.9, as pure functions: spec in, new spec out.
 * Same rules as `transforms.ts`: nothing is mutated or saved, every result is
 * parsed with `siteSpecSchema`, a refusal is returned with a reason and
 * nothing throws.
 *
 * The editor only offers valid choices: a link points at a page of the site
 * (picked from the list) or at an http(s) address; an og image is an image of
 * the media library. The schema still has the last word.
 */

export type NavArea = "header" | "footer";

export type NavTarget =
  { kind: "page"; pageId: string } | { kind: "external"; url: string };

export type SeoResult =
  { ok: true; spec: SiteSpec } | { ok: false; reason: EditRefusal };

const refuse = (reason: EditRefusal): { ok: false; reason: EditRefusal } => ({
  ok: false,
  reason,
});

/** Parse `next`, or say why not. An edit that changes nothing is `unchanged`. */
function accept(spec: SiteSpec, next: unknown): SeoResult {
  if (JSON.stringify(next) === JSON.stringify(spec)) return refuse("unchanged");
  const parsed = siteSpecSchema.safeParse(next);
  return parsed.success ? { ok: true, spec: parsed.data } : refuse("invalid");
}

function checkTarget(spec: SiteSpec, target: NavTarget): EditRefusal | null {
  if (target.kind === "page") {
    return spec.pages.some((page) => page.id === target.pageId)
      ? null
      : "unknown-page";
  }
  return externalTargetSchema.safeParse(target).success ? null : "invalid";
}

function withLinks(
  spec: SiteSpec,
  area: NavArea,
  links: SiteSpec["navigation"][NavArea],
): SeoResult {
  return accept(spec, {
    ...spec,
    navigation: { ...spec.navigation, [area]: links },
  });
}

/** Add a link at the end of the header or footer. */
export function addNavLink(
  spec: SiteSpec,
  area: NavArea,
  label: string,
  target: NavTarget,
): SeoResult {
  const text = label.trim();
  if (text === "") return refuse("invalid");
  const bad = checkTarget(spec, target);
  if (bad) return refuse(bad);
  return withLinks(spec, area, [
    ...spec.navigation[area],
    { label: text, target },
  ]);
}

export function removeNavLink(
  spec: SiteSpec,
  area: NavArea,
  index: number,
): SeoResult {
  const links = spec.navigation[area];
  if (!Number.isInteger(index) || index < 0 || index >= links.length) {
    return refuse("out-of-range");
  }
  return withLinks(
    spec,
    area,
    links.filter((_, i) => i !== index),
  );
}

/** Move a link by `step` places (negative is up). */
export function moveNavLink(
  spec: SiteSpec,
  area: NavArea,
  index: number,
  step: number,
): SeoResult {
  const links = spec.navigation[area];
  const to = index + step;
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= links.length ||
    to < 0 ||
    to >= links.length
  ) {
    return refuse("out-of-range");
  }
  const next = [...links];
  const [moved] = next.splice(index, 1);
  next.splice(to, 0, moved);
  return withLinks(spec, area, next);
}

function changeLink(
  spec: SiteSpec,
  area: NavArea,
  index: number,
  change: (link: SiteSpec["navigation"][NavArea][number]) => unknown,
): SeoResult {
  const links = spec.navigation[area];
  if (!Number.isInteger(index) || index < 0 || index >= links.length) {
    return refuse("out-of-range");
  }
  return withLinks(
    spec,
    area,
    links.map((link, i) =>
      i === index ? (change(link) as typeof link) : link,
    ),
  );
}

export function relabelNavLink(
  spec: SiteSpec,
  area: NavArea,
  index: number,
  label: string,
): SeoResult {
  const text = label.trim();
  if (text === "") return refuse("invalid");
  return changeLink(spec, area, index, (link) => ({ ...link, label: text }));
}

export function setNavTarget(
  spec: SiteSpec,
  area: NavArea,
  index: number,
  target: NavTarget,
): SeoResult {
  const bad = checkTarget(spec, target);
  if (bad) return refuse(bad);
  return changeLink(spec, area, index, (link) => ({ ...link, target }));
}

// ---------------------------------------------------------------------------
// SEO
// ---------------------------------------------------------------------------

/** Advisory lengths: search results and social cards cut text near these. */
export const SEO_ADVICE = { title: 60, description: 160 } as const;

/** A library image, or the reason it cannot be an og image. */
function ogProblem(
  spec: SiteSpec,
  id: string,
  add?: MediaItem,
): EditRefusal | null {
  const item = [...spec.mediaLibrary, ...(add ? [add] : [])].find(
    (entry) => entry.id === id,
  );
  if (!item) return "not-in-library";
  return item.kind === "image" ? null : "invalid";
}

export interface SiteSeoPatch {
  titleTemplate?: string;
  description?: string;
  /** An image of the library, or `null` to remove it. */
  ogImage?: string | null;
}

/** Change the site's SEO defaults. `add` is a new library item picked as the og image. */
export function setSiteSeo(
  spec: SiteSpec,
  patch: SiteSeoPatch,
  add?: MediaItem,
): SeoResult {
  const seo: Record<string, unknown> = { ...spec.meta.seo };
  if (patch.titleTemplate !== undefined) {
    if (patch.titleTemplate.trim() === "") return refuse("invalid");
    seo.titleTemplate = patch.titleTemplate;
  }
  if (patch.description !== undefined) seo.description = patch.description;
  if (patch.ogImage === null) delete seo.ogImage;
  else if (patch.ogImage !== undefined) {
    const bad = ogProblem(spec, patch.ogImage, add);
    if (bad) return refuse(bad);
    seo.ogImage = patch.ogImage;
  }
  return accept(spec, {
    ...spec,
    mediaLibrary: add ? [...spec.mediaLibrary, add] : spec.mediaLibrary,
    meta: { ...spec.meta, seo },
  });
}

/** Make the published site one page (`single`) or one address for each page (`pages`). */
export function setLayout(
  spec: SiteSpec,
  layout: "single" | "pages",
): SeoResult {
  return accept(spec, { ...spec, meta: { ...spec.meta, layout } });
}

/** Keep the header at the top of the window while the page scrolls, or not. */
export function setStickyHeader(spec: SiteSpec, sticky: boolean): SeoResult {
  return accept(spec, {
    ...spec,
    meta: { ...spec.meta, stickyHeader: sticky },
  });
}

export interface PageSeoPatch {
  /** `null` removes the override. */
  title?: string | null;
  description?: string | null;
  ogImage?: string | null;
  noIndex?: boolean | null;
}

/** Change a page's SEO override. A key set to `null` falls back to the site default. */
export function setPageSeo(
  spec: SiteSpec,
  pageId: string,
  patch: PageSeoPatch,
  add?: MediaItem,
): SeoResult {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  if (!page) return refuse("unknown-page");
  const seo: Record<string, unknown> = { ...page.seo };
  for (const key of ["title", "description", "noIndex"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === null || (typeof value === "string" && value.trim() === ""))
      delete seo[key];
    else seo[key] = value;
  }
  if (patch.ogImage === null) delete seo.ogImage;
  else if (patch.ogImage !== undefined) {
    const bad = ogProblem(spec, patch.ogImage, add);
    if (bad) return refuse(bad);
    seo.ogImage = patch.ogImage;
  }
  const nextPage: Record<string, unknown> = { ...page };
  if (Object.keys(seo).length === 0) delete nextPage.seo;
  else nextPage.seo = seo;
  return accept(spec, {
    ...spec,
    mediaLibrary: add ? [...spec.mediaLibrary, add] : spec.mediaLibrary,
    pages: spec.pages.map((candidate) =>
      candidate.id === pageId ? (nextPage as unknown as Page) : candidate,
    ),
  });
}

/** Remove a page's whole SEO override. */
export function clearPageSeo(spec: SiteSpec, pageId: string): SeoResult {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  if (!page) return refuse("unknown-page");
  if (!page.seo) return refuse("unchanged");
  const { seo: _removed, ...rest } = page;
  void _removed;
  return accept(spec, {
    ...spec,
    pages: spec.pages.map((candidate) =>
      candidate.id === pageId ? rest : candidate,
    ),
  });
}
