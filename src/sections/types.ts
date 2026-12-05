import type { ComponentType } from "react";
import type {
  BlogPost,
  Form,
  Gallery,
  MediaItem,
  NavLink,
  SectionOf,
  SectionType,
} from "@/spec";

/** A button in a section's content (hero, about, services...). */
export type ButtonContent = NonNullable<
  SectionOf<"hero">["content"]["primaryButton"]
>;

/** Where a button or link goes: a page, an external URL or an anchor. */
export type LinkTarget = ButtonContent["target"];

/** The media library by id. Build it with `indexMedia`. */
export type MediaIndex = Readonly<Record<string, MediaItem>>;

/**
 * Everything a section needs besides its own content, resolved by the caller
 * (the renderer, P2.8) from the validated spec. A section fetches nothing, so
 * the same component renders in the editor preview, the live site and the
 * exported site.
 */
export interface SectionContext {
  /** `spec.mediaLibrary` by id. A missing id renders nothing (the spec check reports it). */
  media: MediaIndex;
  /** `spec.forms`. A contact section looks its `formId` up here. */
  forms: readonly Form[];
  /** `spec.navigation.footer`. The footer section shows these links. */
  footerLinks: readonly NavLink[];
  /** `spec.galleries`. A gallery section looks its `galleryId` up here (P8.1d). */
  galleries: readonly Gallery[];
  /**
   * The address for a link target. Only the renderer knows the page slugs and
   * whether the site is served from `/` or exported with relative paths, so
   * it decides: `{ kind: "page", pageId }` becomes a path, `anchor` becomes
   * `#id`, `external` is the URL.
   */
  hrefOf: (target: LinkTarget) => string;
  /** The blog (P8.4a): its published posts and addresses, resolved by the renderer. */
  blog: BlogContext;
}

/** One published post and the address of its page, from the page being drawn. */
export interface BlogEntry {
  post: BlogPost;
  href: string;
}

/**
 * What the post list and a post's page need from the blog. Only published
 * posts are here (a draft never renders), newest first.
 */
export interface BlogContext {
  posts: readonly BlogEntry[];
  /** The address of the blog's page (the list); `null` when no page shows it. */
  href: string | null;
  /** `meta.language`, to write a post's date in the site's language. */
  language: string;
  /**
   * The post list's pages (P8.4b), on a page of the list when there are two
   * or more: the one shown (from 1) and the address of each. `null` elsewhere.
   */
  pagination: BlogPagination | null;
  /**
   * On a category's list page (P8.8), the category it shows: the list is
   * that category's posts, under its own heading. `null` elsewhere.
   */
  category: string | null;
  /**
   * Each category that has a page (one with a published post), with the
   * address of its page from the page being drawn, so a post's category
   * links to it. A category not here is shown as plain text.
   */
  categories: readonly { name: string; href: string }[];
}

export interface BlogPagination {
  current: number;
  pages: readonly { number: number; href: string }[];
}

export interface SectionProps<T extends SectionType> {
  section: SectionOf<T>;
  context: SectionContext;
}

/** One component per variant of a section type; the registry in `index.ts` uses it. */
export type VariantMap<T extends SectionType> = {
  [V in SectionOf<T>["variant"]]: ComponentType<SectionProps<T>>;
};
