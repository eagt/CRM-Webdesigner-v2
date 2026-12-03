import {
  sectionRefs,
  siteSpecSchema,
  type LogoSize,
  type MediaItem,
  type SiteSpec,
} from "@/spec";
import type { EditRefusal } from "./transforms";

/**
 * Edits of the header logo (P3.19), as pure functions: spec in, new spec out.
 * Same rules as `seo-transforms.ts`: nothing is mutated or saved, every result
 * is parsed with `siteSpecSchema`, a refusal says why, nothing throws. The logo
 * is an image of the media library; taking it away keeps the file there.
 * The tab icon (`meta.favicon`) and the footer logo follow the logo, so a
 * change of logo never leaves an old one behind.
 */

export type LogoResult =
  { ok: true; spec: SiteSpec } | { ok: false; reason: EditRefusal };

const refuse = (reason: EditRefusal): { ok: false; reason: EditRefusal } => ({
  ok: false,
  reason,
});

function accept(spec: SiteSpec, next: unknown): LogoResult {
  if (JSON.stringify(next) === JSON.stringify(spec)) return refuse("unchanged");
  const parsed = siteSpecSchema.safeParse(next);
  return parsed.success ? { ok: true, spec: parsed.data } : refuse("invalid");
}

type Raw = Record<string, unknown>;

/** A copy of the spec as plain data, to edit and then check with the schema. */
const draft = (
  spec: SiteSpec,
): Raw & {
  meta: Raw;
  pages: { sections: Raw[] }[];
  mediaLibrary: MediaItem[];
} => JSON.parse(JSON.stringify(spec));

/**
 * Change the logo of every footer that shows `from` (the old logo) to `to`
 * (a new one, or none), keeping each section's `media` list in step.
 */
function moveFooterLogos(
  raw: ReturnType<typeof draft>,
  from: string | undefined,
  to: string | undefined,
) {
  if (from === undefined) return;
  for (const page of raw.pages) {
    for (const section of page.sections) {
      const content = section.content as Raw | undefined;
      if (section.type !== "footer" || content?.logo !== from) continue;
      if (to === undefined) delete content.logo;
      else content.logo = to;
      section.media = [
        ...new Set(
          sectionRefs(section as never)
            .filter((r) => r.kind === "media")
            .map((r) => r.id),
        ),
      ];
    }
  }
}

/**
 * Use a library image as the logo. `add` is a file uploaded just now. The tab
 * icon becomes the logo itself until a square copy is made (`setLogoIcon`).
 */
export function setLogo(
  spec: SiteSpec,
  id: string,
  add?: MediaItem,
): LogoResult {
  const raw = draft(spec);
  moveFooterLogos(raw, spec.meta.logo, id);
  if (add) raw.mediaLibrary.push(add);
  raw.meta.logo = id;
  raw.meta.favicon = id;
  return accept(spec, raw);
}

/**
 * The square copy of the logo, made after a logo is chosen, becomes the tab
 * icon. Refused when the logo is no longer `logoId` (the person chose again
 * while the copy was being made).
 */
export function setLogoIcon(
  spec: SiteSpec,
  logoId: string,
  icon: MediaItem,
): LogoResult {
  if (spec.meta.logo !== logoId) return refuse("invalid");
  const raw = draft(spec);
  raw.mediaLibrary.push(icon);
  raw.meta.favicon = icon.id;
  return accept(spec, raw);
}

/** Remove the logo, its look, its tab icon and its place in the footers. The files stay in the library. */
export function clearLogo(spec: SiteSpec): LogoResult {
  if (spec.meta.logo === undefined) return refuse("unchanged");
  const raw = draft(spec);
  moveFooterLogos(raw, spec.meta.logo, undefined);
  delete raw.meta.logo;
  delete raw.meta.logoStyle;
  delete raw.meta.favicon;
  return accept(spec, raw);
}

export type FooterLogoState = "no-footer" | "off" | "on";

const footerSections = (spec: SiteSpec) =>
  spec.pages.flatMap((page) =>
    page.sections.flatMap((section) =>
      section.type === "footer" ? [section] : [],
    ),
  );

/** Whether the logo shows in the footers: `on` when any footer shows it. */
export function footerLogoState(spec: SiteSpec): FooterLogoState {
  const footers = footerSections(spec);
  if (footers.length === 0) return "no-footer";
  return footers.some(
    (f) => spec.meta.logo !== undefined && f.content.logo === spec.meta.logo,
  )
    ? "on"
    : "off";
}

/**
 * Show the logo, small, in every footer (the footer's own `logo`, drawn
 * small by its stylesheet), or take it out again. Needs a logo and a footer.
 */
export function setFooterLogo(spec: SiteSpec, on: boolean): LogoResult {
  const logo = spec.meta.logo;
  if (logo === undefined || footerSections(spec).length === 0)
    return refuse("invalid");
  const raw = draft(spec);
  for (const page of raw.pages) {
    for (const section of page.sections) {
      const content = section.content as Raw | undefined;
      if (section.type !== "footer" || !content) continue;
      if (on) content.logo = logo;
      else if (content.logo === logo) delete content.logo;
      else continue;
      section.media = [
        ...new Set(
          sectionRefs(section as never)
            .filter((r) => r.kind === "media")
            .map((r) => r.id),
        ),
      ];
    }
  }
  return accept(spec, raw);
}

export interface LogoStylePatch {
  /** `undefined` takes the part back to its default. */
  backgroundColor?: string | undefined;
  size?: LogoSize | undefined;
}

/** Change the logo's look. Needs a logo. A part set to `undefined` is dropped; no part left removes the style. */
export function setLogoStyle(
  spec: SiteSpec,
  patch: LogoStylePatch,
): LogoResult {
  if (spec.meta.logo === undefined) return refuse("invalid");
  const merged: Record<string, unknown> = { ...spec.meta.logoStyle };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  const meta: Record<string, unknown> = { ...spec.meta };
  if (Object.keys(merged).length === 0) delete meta.logoStyle;
  else meta.logoStyle = merged;
  return accept(spec, { ...spec, meta });
}

/**
 * Use a library image as the logo for the dark theme (P3.21, `meta.darkLogo`).
 * `add` is a file uploaded just now. Only on a site with a dark theme. The
 * main logo, its look and the tab icon are left as they are.
 */
export function setDarkLogo(
  spec: SiteSpec,
  id: string,
  add?: MediaItem,
): LogoResult {
  if (spec.design.tokens.darkColors === undefined) return refuse("invalid");
  const raw = draft(spec);
  if (add) raw.mediaLibrary.push(add);
  raw.meta.darkLogo = id;
  return accept(spec, raw);
}

/** Stop using a dark-theme logo (the box is unticked). The file stays in the library. */
export function clearDarkLogo(spec: SiteSpec): LogoResult {
  if (spec.meta.darkLogo === undefined) return refuse("unchanged");
  const raw = draft(spec);
  delete raw.meta.darkLogo;
  return accept(spec, raw);
}
