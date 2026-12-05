/**
 * Words the page adds around the sections (P2.9): the skip link, the name of
 * the header navigation and the titles of the post list's later pages and of a category's pages. In one place, like `uiText` in `@/sections`, so a
 * later task can translate them by `meta.language`; today they are English.
 */
export const pageText = {
  skipToContent: "Skip to main content",
  themeToggle: "Dark Theme",
  mainNav: "Main",
  /** The title of the post list's page `n` from 2 (P8.4b): "News, page 2". */
  listPage: (title: string, n: number) => `${title}, page ${n}`,
  /** The title of a category's list page (P8.8): "News: Recipes". */
  categoryPage: (title: string, category: string) => `${title}: ${category}`,
} as const;
