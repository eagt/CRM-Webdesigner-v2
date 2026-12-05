import { render } from "@testing-library/react";
import {
  categoryLists,
  publishedPosts,
  siteSpecSchema,
  sectionVariants,
  type Section,
  type SectionType,
} from "@/spec";
import {
  indexMedia,
  SectionView,
  type LinkTarget,
  type SectionContext,
} from "@/sections";
import { example, specWithSection } from "../spec/section-examples";
import { at, type Json } from "../spec/helpers";

/**
 * Section component tests (P2.7). A section is built the way the renderer
 * will build it: a valid spec (so the content is validated by the real schema),
 * the section parsed out of it, and a context made from the rest of the spec.
 */

export interface Built<T extends SectionType> {
  section: Extract<Section, { type: T }>;
  context: SectionContext;
}

/** Addresses the way a renderer on `/` would write them. */
export function hrefOf(target: LinkTarget): string {
  switch (target.kind) {
    case "page":
      return target.pageId === "page_home" ? "/" : `/${target.pageId}`;
    case "anchor":
      return `#${target.anchorId}`;
    case "external":
      return target.url;
  }
}

export interface BuildOptions {
  /** Change the example's content (a plain JSON object) before it is parsed. */
  content?: (content: Json) => void;
  /** Replace the whole content. */
  replaceContent?: Json;
  /** Add items to `mediaLibrary` (and list their ids in the section's `media`). */
  media?: Json[];
  /** Change the spec before it is parsed (forms, navigation...). */
  spec?: (spec: Json) => void;
  /** Change the section envelope (`anchorId`, ...). */
  envelope?: (section: Json) => void;
}

export function build<T extends SectionType>(
  type: T,
  variant: string,
  options: BuildOptions = {},
): Built<T> {
  const raw = example(type);
  raw.variant = variant;
  if (options.replaceContent)
    raw.content = structuredClone(options.replaceContent);
  options.content?.(raw.content as Json);
  options.envelope?.(raw);
  const spec = specWithSection(raw);
  for (const item of options.media ?? []) {
    (spec.mediaLibrary as Json[]).push(structuredClone(item));
    (raw.media as string[]).push(item.id as string);
  }
  options.spec?.(spec);
  const parsed = siteSpecSchema.parse(spec);
  const section = parsed.pages[0].sections[0] as Extract<Section, { type: T }>;
  return {
    section,
    context: {
      media: indexMedia(parsed.mediaLibrary),
      forms: parsed.forms,
      footerLinks: parsed.navigation.footer,
      galleries: parsed.galleries,
      hrefOf,
      // As a renderer on `/` with the blog at `/blog` would give it (P8.4a).
      blog: {
        posts: publishedPosts(parsed.blog).map((post) => ({
          post,
          href: `/blog/${post.slug}`,
        })),
        href: "/blog",
        language: parsed.meta.language,
        pagination: null,
        category: null,
        // Each category with a published post has a page (P8.8).
        categories: categoryLists(parsed.blog).map((list) => ({
          name: list.category,
          href: `/blog/category/${list.slug}`,
        })),
      },
    },
  };
}

/** Render a built section with the registry's own `SectionView`. */
export function renderSection<T extends SectionType>(built: Built<T>) {
  return render(
    <SectionView section={built.section} context={built.context} />,
  );
}

/** Every `[type, variant]` of the types that have components. */
export const implementedVariants = (
  [
    "hero",
    "about",
    "services",
    "features",
    "testimonials",
    "faq",
    "pricing",
    "team",
    "gallery",
    "contact",
    "cta",
    "custom",
    "blogPost",
    "footer",
  ] as const
).flatMap((type) =>
  sectionVariants[type].map((variant) => [type, variant] as const),
);

/** A video of the library with captions, for tests that show one. */
export const captionedVideo: Json = {
  id: "media_captioned",
  kind: "video",
  source: { type: "upload", url: "/media/talk.mp4", mimeType: "video/mp4" },
  title: "The baker explains the sourdough",
  poster: "media_hero",
  captions: [{ language: "en", url: "/media/talk.en.vtt" }],
};

export const youtubeVideo: Json = {
  id: "media_yt",
  kind: "video",
  source: { type: "youtube", videoId: "dQw4w9WgXcQ" },
  title: "A tour of the bakery",
};

export const vimeoVideo: Json = {
  id: "media_vimeo",
  kind: "video",
  source: { type: "vimeo", videoId: "76979871" },
  title: "Bread through the years",
};

export { at, example };
