import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// X.25 Part B, layout: the preview fills its column, and Mark Up sits at the
// top right of the preview. jsdom has no layout, so these read the rules.

const review = readFileSync("src/crm/review/review.module.css", "utf8");
const portal = readFileSync("src/crm/portal/portal.module.css", "utf8");
const page = readFileSync(
  "src/app/(app)/(signed-in)/(framed)/companies/[companyId]/page.tsx",
  "utf8",
);

/** The declarations of the first rule for `selector` (outside any media query). */
function rule(css: string, selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `${selector} rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
}

describe("review layout", () => {
  it("the company page is wide from 64rem, so the preview has room beside the comment box", () => {
    expect(page).toContain("portalStyles.companyPage");
    expect(page).not.toContain("authStyles.wide");
    const wide = portal.slice(portal.indexOf("@media (min-width: 64rem)"));
    expect(wide).toMatch(
      /\.companyPage\s*{[^}]*max-width:\s*var\(--crm-editor-max-width\)/,
    );
    expect(rule(portal, ".companyPage")).toMatch(
      /max-width:\s*var\(--crm-content-width\)/,
    );
  });

  it("the two modes sit side by side, wrapping on a narrow screen", () => {
    expect(rule(review, ".modes")).toMatch(/flex-direction:\s*row/);
    expect(rule(review, ".modes")).toMatch(/flex-wrap:\s*wrap/);
  });

  it("the two buttons beside highlighted words sit side by side", () => {
    expect(rule(review, ".choose")).toMatch(/width:\s*max-content/);
    expect(rule(review, ".chooseActions")).toMatch(/flex-wrap:\s*nowrap/);
  });

  it("the comments sit below the preview, full width, as a grid of cards", () => {
    const tablet = review.slice(review.indexOf("@media (min-width: 48rem)"));
    const layout = tablet.slice(0, tablet.indexOf("\n}\n"));
    expect(layout).not.toMatch(/\.reviewLayout\s*{[^}]*grid-template-columns/);
    expect(rule(review, ".threads")).toMatch(/repeat\(auto-fill/);
  });
});
