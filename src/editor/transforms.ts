import {
  sectionRefs,
  sectionVariants,
  type MediaItem,
  siteSpecSchema,
  type Section,
  type SectionStyle,
  type SectionType,
  type SiteSpec,
  type TextBoxes,
  type TextStyles,
  type HeaderStyle,
} from "@/spec";
import type { ContentIssue } from "./content-form";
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
  | "unknown-media"
  | "unknown-gallery"
  | "unknown-post"
  | "in-use"
  | "out-of-range"
  | "unchanged"
  | "footer-last"
  | "one-footer"
  | "not-in-library"
  | "unknown-variant"
  | "not-on-scale"
  | "not-curated"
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

/** The first `gallery-<n>` id (n from 1) no gallery of the spec has. */
export function newGalleryId(spec: SiteSpec): string {
  const taken = new Set(spec.galleries.map((gallery) => gallery.id));
  let n = 1;
  while (taken.has(`gallery-${n}`)) n += 1;
  return `gallery-${n}`;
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
  // A gallery section points at a gallery: it gets a new, empty one (P8.2).
  const galleryId = type === "gallery" ? newGalleryId(spec) : "";
  const base: SiteSpec =
    type === "gallery"
      ? {
          ...spec,
          galleries: [...spec.galleries, { id: galleryId, items: [] }],
        }
      : spec;
  const created = starterSection(
    type,
    id,
    sectionVariants[type][0],
    spec.meta.name,
    galleryId,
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
  const next = withSections(base, pageId, list);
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

/** Where a section is: its page, and its place on it. */
function locate(spec: SiteSpec, sectionId: string) {
  for (const [pageIndex, page] of spec.pages.entries()) {
    const sectionIndex = page.sections.findIndex(
      (candidate) => candidate.id === sectionId,
    );
    if (sectionIndex !== -1) {
      return {
        page,
        pageIndex,
        sectionIndex,
        section: page.sections[sectionIndex],
      };
    }
  }
  return null;
}

/**
 * The media ids the content uses, which the envelope's `media` list must
 * list (`siteSpecSchema` checks it). Content that is not valid yet (mid-edit)
 * keeps the list as it was: the schema then refuses the edit anyway.
 */
function mediaUsedBy(section: Section, content: unknown): string[] {
  try {
    const refs = sectionRefs({ ...section, content } as Section);
    return [
      ...new Set(refs.filter((r) => r.kind === "media").map((r) => r.id)),
    ];
  } catch {
    return section.media;
  }
}

export type ContentResult =
  | { ok: true; spec: SiteSpec }
  | { ok: false; reason: Exclude<EditRefusal, "invalid">; issues: [] }
  | { ok: false; reason: "invalid"; issues: ContentIssue[] };

/**
 * Replace a section's `content` (P4.3). The result is the whole spec parsed
 * with `siteSpecSchema`, so a value the schema refuses never reaches the
 * draft, and the rules are the spec's own: the form copies none of them. An
 * invalid value comes back as `reason: "invalid"` with the schema's issues,
 * paths relative to `content`, for the form to show next to its fields.
 * `unchanged`: the content is what it already was. The envelope (id, type,
 * variant, media list, visibility) is never touched.
 */
export function updateSectionContent(
  spec: SiteSpec,
  sectionId: string,
  content: unknown,
  options: { addMedia?: MediaItem } = {},
): ContentResult {
  const found = locate(spec, sectionId);
  if (!found) return { ok: false, reason: "unknown-section", issues: [] };
  const { page, pageIndex, sectionIndex, section } = found;
  if (
    !options.addMedia &&
    JSON.stringify(section.content) === JSON.stringify(content)
  ) {
    return { ok: false, reason: "unchanged", issues: [] };
  }
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    mediaLibrary: options.addMedia
      ? [...spec.mediaLibrary, options.addMedia]
      : spec.mediaLibrary,
    pages: spec.pages.map((candidate) =>
      candidate.id === page.id
        ? {
            ...candidate,
            sections: candidate.sections.map((entry) =>
              entry.id === sectionId
                ? {
                    ...entry,
                    content,
                    media: mediaUsedBy(entry, content),
                  }
                : entry,
            ),
          }
        : candidate,
    ),
  });
  if (parsed.success) return { ok: true, spec: parsed.data };
  const prefix = ["pages", pageIndex, "sections", sectionIndex, "content"];
  const issues = parsed.error.issues.map((issue): ContentIssue => {
    const inContent = prefix.every((step, i) => issue.path[i] === step);
    const extra = issue as {
      origin?: string;
      minimum?: unknown;
      format?: string;
    };
    return {
      // An issue elsewhere in the spec is reported against the content as a whole.
      path: inContent
        ? issue.path
            .slice(prefix.length)
            .filter((step): step is string | number => typeof step !== "symbol")
        : [],
      code: issue.code,
      message: issue.message,
      origin: extra.origin,
      minimum: typeof extra.minimum === "number" ? extra.minimum : undefined,
      format: extra.format,
    };
  });
  return { ok: false, reason: "invalid", issues };
}

/** Show or hide a section on the live site (the preview always shows it). */
export function setSectionVisible(
  spec: SiteSpec,
  sectionId: string,
  visible: boolean,
): EditResult<{ visible: boolean }> {
  const found = locate(spec, sectionId);
  if (!found) return refuse("unknown-section");
  if (found.section.visible === visible) return refuse("unchanged");
  const next = withSections(
    spec,
    found.page.id,
    found.page.sections.map((candidate) =>
      candidate.id === sectionId ? { ...candidate, visible } : candidate,
    ),
  );
  if (!next) return refuse("invalid");
  return { ok: true, spec: next, visible };
}

/**
 * A part of a section's look to change, or `undefined` to take it back to the
 * site's (P3.16).
 */
export type SectionStylePatch = {
  [Key in keyof SectionStyle]?: SectionStyle[Key] | undefined;
};

/**
 * Change a section's own look: the parts in `patch` are set, a part set to
 * `undefined` is taken away, and when no part is left the section has no
 * `style` at all (the missing key means "as the site"). Nothing else about the
 * section changes. Parsed with `siteSpecSchema`: a colour that is not a hex
 * colour, a font that is not on the list or a step that is not offered is
 * refused (`invalid`), and a patch that changes nothing is `unchanged`.
 */
export function setSectionStyle(
  spec: SiteSpec,
  sectionId: string,
  patch: SectionStylePatch,
): EditResult {
  const found = locate(spec, sectionId);
  if (!found) return refuse("unknown-section");
  const merged: Record<string, unknown> = { ...found.section.style };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  const style = Object.keys(merged).length > 0 ? merged : undefined;
  if (
    JSON.stringify(style ?? null) ===
    JSON.stringify(found.section.style ?? null)
  ) {
    return refuse("unchanged");
  }
  const next = withSections(
    spec,
    found.page.id,
    found.page.sections.map((candidate) => {
      if (candidate.id !== sectionId) return candidate;
      // The old style goes; the new one (if any) takes its place.
      const rest: Record<string, unknown> = { ...candidate };
      delete rest.style;
      return style ? { ...rest, style } : rest;
    }),
  );
  if (!next) return refuse("invalid");
  return { ok: true, spec: next };
}

export type HeaderStylePatch = {
  [Key in keyof HeaderStyle]?: HeaderStyle[Key] | undefined;
};

/**
 * Change the header's own look (X.14, `design.navbar`): the parts set are
 * changed, a part set to `undefined` goes back to the site's, and a style
 * with no part left is removed. Parsed with `siteSpecSchema`.
 */
export function setHeaderStyle(
  spec: SiteSpec,
  patch: HeaderStylePatch,
): EditResult {
  const merged: Record<string, unknown> = { ...spec.design.navbar };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  const header = Object.keys(merged).length > 0 ? merged : undefined;
  if (
    JSON.stringify(header ?? null) ===
    JSON.stringify(spec.design.navbar ?? null)
  ) {
    return refuse("unchanged");
  }
  const design: Record<string, unknown> = { ...spec.design };
  delete design.navbar;
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    design: header ? { ...design, navbar: header } : design,
  });
  if (!parsed.success) return refuse("invalid");
  return { ok: true, spec: parsed.data };
}

/**
 * Set a section's `textStyles` (P3.17), or take them all away with
 * `undefined`. Parsed with `siteSpecSchema`; no change is `unchanged`.
 */
export function setTextStyles(
  spec: SiteSpec,
  sectionId: string,
  styles: TextStyles | undefined,
): EditResult {
  const found = locate(spec, sectionId);
  if (!found) return refuse("unknown-section");
  if (
    JSON.stringify(styles ?? null) ===
    JSON.stringify(found.section.textStyles ?? null)
  ) {
    return refuse("unchanged");
  }
  const next = withSections(
    spec,
    found.page.id,
    found.page.sections.map((candidate) => {
      if (candidate.id !== sectionId) return candidate;
      const rest: Record<string, unknown> = { ...candidate };
      delete rest.textStyles;
      return styles ? { ...rest, textStyles: styles } : rest;
    }),
  );
  if (!next) return refuse("invalid");
  return { ok: true, spec: next };
}

/**
 * Set a section's `textBoxes` (X.17), or take them all away with `undefined`.
 * Parsed with `siteSpecSchema`; no change is `unchanged`.
 */
export function setTextBoxes(
  spec: SiteSpec,
  sectionId: string,
  boxes: TextBoxes | undefined,
): EditResult {
  const found = locate(spec, sectionId);
  if (!found) return refuse("unknown-section");
  if (
    JSON.stringify(boxes ?? null) ===
    JSON.stringify(found.section.textBoxes ?? null)
  ) {
    return refuse("unchanged");
  }
  const next = withSections(
    spec,
    found.page.id,
    found.page.sections.map((candidate) => {
      if (candidate.id !== sectionId) return candidate;
      const rest: Record<string, unknown> = { ...candidate };
      delete rest.textBoxes;
      return boxes ? { ...rest, textBoxes: boxes } : rest;
    }),
  );
  if (!next) return refuse("invalid");
  return { ok: true, spec: next };
}

/** What can change about a library item after it was added. */
export type MediaPatch = Partial<{
  alt: string;
  title: string;
  licenceNote: string | undefined;
  captions: { language: string; url: string }[] | undefined;
}>;

/**
 * Change the details of a library item (alt text, title, credit, captions)
 * everywhere it is used, because sections only hold its id. Parsed with
 * `siteSpecSchema`: an empty alt text or title is refused (`invalid`). The
 * file, kind and id never change here.
 */
export function updateMediaItem(
  spec: SiteSpec,
  mediaId: string,
  patch: MediaPatch,
): EditResult {
  const item = spec.mediaLibrary.find((entry) => entry.id === mediaId);
  if (!item) return refuse("unknown-media");
  const allowed: (keyof MediaPatch)[] =
    item.kind === "image"
      ? ["alt", "licenceNote"]
      : ["title", "licenceNote", "captions"];
  const next: Record<string, unknown> = { ...item };
  for (const key of allowed) {
    if (!(key in patch)) continue;
    if (patch[key] === undefined) delete next[key];
    else next[key] = patch[key];
  }
  if (JSON.stringify(next) === JSON.stringify(item)) return refuse("unchanged");
  const parsed = siteSpecSchema.safeParse({
    ...spec,
    mediaLibrary: spec.mediaLibrary.map((entry) =>
      entry.id === mediaId ? next : entry,
    ),
  });
  return parsed.success ? { ok: true, spec: parsed.data } : refuse("invalid");
}

/** The smallest unused id of the form `image-<n>` or `video-<n>`. */
export function newMediaId(spec: SiteSpec, kind: MediaItem["kind"]): string {
  const taken = new Set(spec.mediaLibrary.map((entry) => entry.id));
  for (let n = 1; ; n += 1) {
    const id = `${kind}-${n}`;
    if (!taken.has(id)) return id;
  }
}
