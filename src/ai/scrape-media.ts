import { siteSpecSchema, type ImageMedia, type SiteSpec } from "@/spec";
import type { ScrapedImage } from "@/scrape";
import { IMPORTED_GALLERY_ID, type SectionPictures } from "./scrape-apply";

/**
 * Imported pictures placed in a scraped site's spec (P7.4). Pure: fetching
 * and storing are `src/crm`'s. Which slot a picture fills, its library id and
 * its licence note come from code; the result is parsed with `siteSpecSchema`.
 *
 * The slots: the header logo (`meta.logo`), the `visual` of each hero and
 * about section P7.3 named, and since P8.6c each picture of the gallery a URL
 * import planned (one target per picture, filling the section's `galleries[]`
 * entry in order). A gallery the import could fill with nothing is removed.
 */

/** Marks a library item as taken from the source site: its rights are not checked. */
export const IMPORTED_FROM_SOURCE = "Imported from source";

/** "Imported from source: <address>". */
export const importedLicenceNote = (src: string): string =>
  `${IMPORTED_FROM_SOURCE}: ${src}`;

export type MediaTarget =
  | { kind: "logo" }
  | { kind: "section"; sectionId: string }
  /** One picture of a gallery section's `galleries[]` entry (P8.6c). */
  | { kind: "gallery"; sectionId: string };

export interface TargetPictures {
  target: MediaTarget;
  /** The source's pictures for it, best first. */
  images: ScrapedImage[];
}

const VISUAL_TYPES = new Set(["hero", "about"]);

type AnySection = SiteSpec["pages"][number]["sections"][number];

function findSection(spec: SiteSpec, id: string): AnySection | undefined {
  for (const page of spec.pages) {
    const found = page.sections.find((section) => section.id === id);
    if (found) return found;
  }
  return undefined;
}

const contentOf = (section: AnySection) =>
  section.content as {
    heading?: string;
    subheading?: string;
    body?: string;
    visual?: string;
  };

/**
 * The slots to fill, in order: the logo, then each hero and about section
 * P7.3 gave pictures for. A slot that already has a picture, a section that
 * is not in the spec or has no visual slot, and an empty list are left out.
 */
export function pictureTargets(
  spec: SiteSpec,
  pictures: readonly SectionPictures[],
  logo: ScrapedImage | null,
): TargetPictures[] {
  const targets: TargetPictures[] = [];
  if (logo && !spec.meta.logo) {
    targets.push({ target: { kind: "logo" }, images: [{ ...logo }] });
  }
  for (const { sectionId, images } of pictures) {
    const section = findSection(spec, sectionId);
    if (section?.type === "gallery") {
      for (const image of images) {
        targets.push({
          target: { kind: "gallery", sectionId },
          images: [{ ...image }],
        });
      }
      continue;
    }
    if (
      !section ||
      !VISUAL_TYPES.has(section.type) ||
      contentOf(section).visual ||
      images.length === 0
    ) {
      continue;
    }
    targets.push({
      target: { kind: "section", sectionId },
      images: images.map((image) => ({ ...image })),
    });
  }
  return targets;
}

/** What surrounds a slot, for alt text: the section's heading and text, or the site's name for the logo. */
export function targetText(
  spec: SiteSpec,
  target: MediaTarget,
): {
  section: "hero" | "about" | "gallery" | "logo";
  heading: string;
  text?: string;
} {
  if (target.kind === "logo") {
    return { section: "logo", heading: spec.meta.name };
  }
  const section = findSection(spec, target.sectionId);
  if (target.kind === "gallery") {
    if (section?.type !== "gallery") {
      throw new Error(`Section ${target.sectionId} is not a gallery`);
    }
    return {
      section: "gallery",
      heading: section.content.heading ?? spec.meta.name,
    };
  }
  if (!section || !VISUAL_TYPES.has(section.type)) {
    throw new Error(`Section ${target.sectionId} has no visual slot`);
  }
  const content = contentOf(section);
  const text = section.type === "hero" ? content.subheading : content.body;
  return {
    section: section.type as "hero" | "about",
    heading: content.heading ?? spec.meta.name,
    ...(text ? { text } : {}),
  };
}

/** A stored picture and the slots it fills. */
export interface ImportedImage {
  /** The source's address (kept in the licence note). */
  src: string;
  /** Where our storage serves it. */
  url: string;
  width: number;
  height: number;
  alt: string;
  targets: MediaTarget[];
}

const MAX_ID = 64;

/** A section's gallery entry, or a thrown error when the target is not one. */
function galleryOf(spec: SiteSpec, sectionId: string) {
  const section = findSection(spec, sectionId);
  const gallery =
    section?.type === "gallery"
      ? spec.galleries.find((g) => g.id === section.content.galleryId)
      : undefined;
  if (!gallery) throw new Error(`Section ${sectionId} has no gallery`);
  return gallery;
}

/**
 * The spec without the imported gallery when it holds no picture: its
 * section (wherever it is) and its `galleries[]` entry. A gallery the team
 * made is never touched.
 */
function withoutEmptyImportedGallery(spec: SiteSpec): SiteSpec {
  const entry = spec.galleries.find((g) => g.id === IMPORTED_GALLERY_ID);
  if (!entry || entry.items.length > 0) return spec;
  return {
    ...spec,
    galleries: spec.galleries.filter((g) => g !== entry),
    pages: spec.pages.map((page) => ({
      ...page,
      sections: page.sections.filter(
        (section) =>
          section.type !== "gallery" ||
          section.content.galleryId !== IMPORTED_GALLERY_ID,
      ),
    })),
  };
}

function baseId(target: MediaTarget): string {
  if (target.kind === "logo") return "img_logo";
  const rest = target.sectionId.replace(/^sec_/, "");
  return `img_${rest}`.slice(0, MAX_ID - 4);
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
  taken.add(id);
  return id;
}

/**
 * The spec with each picture added to the library (licence note and source
 * address) and set in its slots: `meta.logo`, the section's `visual` (and
 * its `media` list), or the end of a gallery's items (P8.6c). Ids are
 * `img_logo` and `img_<page>_<type>`, made unique against the library. An
 * imported gallery left with no picture is removed. The input is not changed.
 * Throws when the result is not a valid spec, or a target section has no slot
 * of that kind.
 */
export function attachImportedMedia(
  spec: SiteSpec,
  images: readonly ImportedImage[],
): { spec: SiteSpec; ids: string[] } {
  if (images.length === 0) {
    const pruned = withoutEmptyImportedGallery(spec);
    return {
      spec: pruned === spec ? spec : siteSpecSchema.parse(pruned),
      ids: [],
    };
  }
  const next = structuredClone(spec);
  const taken = new Set(next.mediaLibrary.map((item) => item.id));
  const ids: string[] = [];

  for (const image of images) {
    const first = image.targets[0];
    if (!first) continue;
    const id = uniqueId(baseId(first), taken);
    const item: ImageMedia = {
      id,
      kind: "image",
      url: image.url,
      alt: image.alt,
      width: image.width,
      height: image.height,
      licenceNote: importedLicenceNote(image.src),
    };
    next.mediaLibrary.push(item);
    ids.push(id);

    for (const target of image.targets) {
      if (target.kind === "logo") {
        next.meta.logo = id;
        continue;
      }
      if (target.kind === "gallery") {
        galleryOf(next, target.sectionId).items.push({ mediaId: id });
        continue;
      }
      const section = findSection(next, target.sectionId);
      if (!section || !VISUAL_TYPES.has(section.type)) {
        throw new Error(`Section ${target.sectionId} has no visual slot`);
      }
      contentOf(section).visual = id;
      if (!section.media.includes(id)) section.media.push(id);
    }
  }
  return { spec: siteSpecSchema.parse(withoutEmptyImportedGallery(next)), ids };
}
