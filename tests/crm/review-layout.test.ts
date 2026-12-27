import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// X.25 Part B, layout: the preview fills its column, and Mark Up sits at the
// top right of the preview. jsdom has no layout, so these read the rules
// (UI4.6: the classes in the components, since the review CSS module is gone;
// UI5.1: `portal.module.css` is one of the three kept layout files, pinned by
// `tests/lint/old-css.test.ts`).

const siteReview = readFileSync("src/crm/review/SiteReview.tsx", "utf8");
const reviewUi = readFileSync("src/crm/review/review-ui.tsx", "utf8");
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

/** The value of a constant's string in `review-ui.tsx`. */
function constant(name: string): string {
  const match = new RegExp(`export const ${name} =\\s*"([^"]*)"`).exec(
    reviewUi,
  );
  expect(match, `${name} constant`).not.toBeNull();
  return match![1];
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
    expect(siteReview).toMatch(/className="flex flex-row flex-wrap/);
  });

  it("the two buttons beside highlighted words sit side by side", () => {
    expect(siteReview).toContain("w-max max-w-full md:w-max");
    expect(siteReview).toContain('className="flex flex-nowrap gap-2"');
  });

  it("the comment box is a sheet on a phone and floats beside the words from 48rem", () => {
    const floating = constant("FLOATING");
    expect(floating).toContain("fixed inset-x-0 bottom-0");
    expect(floating).toContain("md:absolute");
    expect(floating).toContain("md:left-[var(--box-left");
    expect(floating).toContain("md:top-[var(--box-top");
  });

  it("the comments sit below the preview, full width, as a grid of cards", () => {
    expect(siteReview).not.toMatch(/md:grid-cols|lg:grid-cols/);
    expect(constant("CARD_LIST")).toContain("repeat(auto-fill");
  });
});
