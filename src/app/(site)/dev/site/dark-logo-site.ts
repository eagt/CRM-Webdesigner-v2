import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  adjustColors,
  generateDarkPalette,
  siteSpecSchema,
  type SiteSpec,
} from "@/spec";

/**
 * The `dark-logo` dev site (P3.21): the studio fixture with a dark theme (the
 * editor's "Add a Dark Theme" palette), a logo and a second logo for the dark
 * theme (`meta.darkLogo`). The editor opens it at
 * `/dev/editor/fixture/dark-logo`. The dev site does not draw it (see
 * `plan.ts`): the theme switch needs `THEME_SCRIPT`, which only the finished
 * document of `renderPageHtml` carries, so its screenshot and e2e tests serve
 * that, as the export will. The two pictures are addresses on a host that
 * does not exist; the tests answer them.
 */
export const DARK_LOGO_FIXTURE = "dark-logo";
export const DARK_LOGO_URLS = {
  light: "https://images.studionorth.example/logo-dark-ink.png",
  dark: "https://images.studionorth.example/logo-white.png",
} as const;

export function loadDarkLogoSite(): SiteSpec {
  const raw = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests", "fixtures", "spec", "valid-studio.json"),
      "utf8",
    ),
  ) as {
    meta: Record<string, unknown>;
    mediaLibrary: unknown[];
    design: { tokens: { colors: { primary: string }; darkColors?: unknown } };
  };
  raw.design.tokens.darkColors = adjustColors(
    generateDarkPalette(raw.design.tokens.colors.primary),
  ).colors;
  raw.mediaLibrary.push(
    {
      id: "img_logo",
      kind: "image",
      url: DARK_LOGO_URLS.light,
      alt: "Studio North logo",
      width: 480,
      height: 160,
    },
    {
      id: "img_logo_dark",
      kind: "image",
      url: DARK_LOGO_URLS.dark,
      alt: "Studio North logo white",
      width: 480,
      height: 160,
    },
  );
  raw.meta.logo = "img_logo";
  raw.meta.darkLogo = "img_logo_dark";
  return siteSpecSchema.parse(raw);
}
