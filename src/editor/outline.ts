import { isImplemented } from "@/sections";
import type { SectionType, SiteSpec } from "@/spec";
import { SECTION_TYPE_LABEL } from "./strings";

/** One page, as the page list shows it. */
export interface PageEntry {
  id: string;
  title: string;
  slug: string;
  /** The address inside the site: `/` for the home page, `/about`. */
  path: string;
  sectionCount: number;
}

/** One section, as the section list shows it. */
export interface SectionEntry {
  id: string;
  type: SectionType;
  /** What the type is called (`Top banner`). */
  label: string;
  /** The section's own heading, shortened, to tell two of a kind apart; `null` when it has none. */
  hint: string | null;
  /** `false`: the live site and the export leave it out (the preview still shows it). */
  visible: boolean;
  /** `false`: the type has no component yet, so the preview leaves it out. */
  drawn: boolean;
}

const HINT_LENGTH = 60;

/**
 * The section's own heading when it has a plain-text one. Content is a
 * different shape for every type, so this reads only a string `heading`, which
 * most types have, and never fails for one that has none.
 */
function headingOf(content: unknown): string | null {
  if (typeof content !== "object" || content === null) return null;
  const heading = (content as { heading?: unknown }).heading;
  if (typeof heading !== "string") return null;
  const text = heading.replace(/\s+/g, " ").trim();
  if (text === "") return null;
  return text.length > HINT_LENGTH
    ? `${text.slice(0, HINT_LENGTH - 1).trimEnd()}…`
    : text;
}

/** The pages of the spec in order. Pure. */
export function pageEntries(spec: SiteSpec): PageEntry[] {
  return spec.pages.map((page) => ({
    id: page.id,
    title: page.title,
    slug: page.slug,
    path: page.slug === "" ? "/" : `/${page.slug}`,
    sectionCount: page.sections.length,
  }));
}

/** The sections of one page in order (empty for an unknown page). Pure. */
export function sectionEntries(spec: SiteSpec, pageId: string): SectionEntry[] {
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  if (!page) return [];
  return page.sections.map((section) => ({
    id: section.id,
    type: section.type,
    label: SECTION_TYPE_LABEL[section.type],
    hint: headingOf(section.content),
    visible: section.visible,
    drawn: isImplemented(section.type),
  }));
}
