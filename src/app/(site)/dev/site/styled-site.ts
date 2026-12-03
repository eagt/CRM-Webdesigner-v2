import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  adjustColors,
  generateDarkPalette,
  siteSpecSchema,
  type SiteSpec,
} from "@/spec";

/**
 * The `styled-themes` dev site (P3.20a): the studio fixture with a dark theme
 * (the editor's "Add a Dark Theme" palette), a section with its own text and
 * button colours on the site background, a section with its own background,
 * and a coloured and a highlighted word in the top heading. The editor opens
 * it at `/dev/editor/fixture/styled-themes`; the dev site does not draw it (see
 * `plan.ts`), so its screenshot and e2e tests serve `renderPageHtml`. Made
 * here, not in `tests/fixtures/spec`, because the other tests treat every
 * `valid-*.json` there as a fixture.
 */
export const STYLED_FIXTURE = "styled-themes";

interface Raw {
  design: { tokens: { colors: { primary: string }; darkColors?: unknown } };
  pages: {
    sections: {
      id: string;
      style?: unknown;
      textStyles?: unknown;
    }[];
  }[];
}

export function loadStyledSite(): SiteSpec {
  const raw = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests", "fixtures", "spec", "valid-studio.json"),
      "utf8",
    ),
  ) as Raw;
  raw.design.tokens.darkColors = adjustColors(
    generateDarkPalette(raw.design.tokens.colors.primary),
  ).colors;
  const home = raw.pages[0]!.sections;
  const byId = (id: string) => home.find((section) => section.id === id)!;
  // On the site background: its own (dark) text and button colours, which
  // must move to a lighter shade in the dark theme.
  byId("sec_home_about").style = {
    textColor: "#3b1d5e",
    buttonColor: "#8a1c3c",
  };
  // Its own background: the same in both themes. (The footer: the features
  // section has no design yet, so it is not drawn.)
  byId("sec_home_footer").style = { backgroundColor: "#fff4d6" };
  // A coloured word and a highlighted word in the top heading.
  byId("sec_home_hero").textStyles = {
    heading: [
      { start: 0, end: 6, color: "#0b4d2c", bold: true },
      { start: 7, end: 11, highlight: "#fde047" },
    ],
  };
  return siteSpecSchema.parse(raw);
}
