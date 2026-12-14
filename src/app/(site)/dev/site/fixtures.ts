import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { DARK_LOGO_FIXTURE, loadDarkLogoSite } from "./dark-logo-site";
import {
  loadTemplateSite,
  TEMPLATE_FIXTURES,
  templateOfFixture,
} from "./essential-site";
import { loadOnePageSite, ONE_PAGE_FIXTURE } from "./one-page-site";
import { loadStyledSite, STYLED_FIXTURE } from "./styled-site";
import { loadVariants, VARIANTS_FIXTURE } from "./variants";

/**
 * The spec fixtures the dev site renders (`/dev/site/<fixture>/<slug>`): the
 * `valid-*.json` files of `tests/fixtures/spec`, read from disk when the app is
 * built, so the route needs no database and calls no server. P2.10's screenshot
 * tests open the same addresses.
 */
const DIR = join(process.cwd(), "tests", "fixtures", "spec");

/**
 * Names such as `valid-studio`, sorted, then `variants` (P2.10): one page per
 * section variant, made in `variants.ts`, not a file; and `template-<id>`
 * (P3.5, one per template since P10.1): a questionnaire site made with that template, in `essential-site.ts`;
 * `styled-themes` (P3.20a): styled sections and words with a dark theme, in
 * `styled-site.ts`; `one-page` (P3.20c): the studio site as one page, in
 * `one-page-site.ts`; and `dark-logo` (P3.21): a logo for each theme, in
 * `dark-logo-site.ts`.
 */
export function fixtureNames(): string[] {
  return [
    ...readdirSync(DIR)
      .filter((file) => /^valid-[a-z0-9-]+\.json$/.test(file))
      .map((file) => file.replace(/\.json$/, ""))
      .sort(),
    VARIANTS_FIXTURE,
    ...TEMPLATE_FIXTURES,
    STYLED_FIXTURE,
    ONE_PAGE_FIXTURE,
    DARK_LOGO_FIXTURE,
  ];
}

/** The parsed fixture, or `undefined` for a name that is not a fixture. */
export function loadFixture(name: string): SiteSpec | undefined {
  if (name === VARIANTS_FIXTURE) return loadVariants();
  const template = templateOfFixture(name);
  if (template) return loadTemplateSite(template);
  if (name === STYLED_FIXTURE) return loadStyledSite();
  if (name === ONE_PAGE_FIXTURE) return loadOnePageSite();
  if (name === DARK_LOGO_FIXTURE) return loadDarkLogoSite();
  if (!fixtureNames().includes(name)) return undefined;
  return siteSpecSchema.parse(
    JSON.parse(readFileSync(join(DIR, `${name}.json`), "utf8")),
  );
}
