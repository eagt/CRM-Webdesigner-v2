/**
 * Words the page adds around the sections (P2.9): the skip link, the name of
 * the header navigation and the title of a later page of the post list. In one place, like `uiText` in `@/sections`, so a
 * later task can translate them by `meta.language`; today they are English.
 */
export const pageText = {
  skipToContent: "Skip to main content",
  themeToggle: "Dark Theme",
  mainNav: "Main",
  /** The title of the post list's page `n` from 2 (P8.4b): "News, page 2". */
  listPage: (title: string, n: number) => `${title}, page ${n}`,
} as const;
