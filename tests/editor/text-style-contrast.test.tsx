import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TextStylePanel } from "@/editor/TextStylePanel";
import { runContrast } from "@/editor/text-style";
import {
  adjustShade,
  contrastRatio,
  CONTRAST_REQUIREMENTS,
  createDefaultTokens,
} from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";

// P3.20b: styled words are checked for contrast like a section's colours: the
// words' colour against what is behind them (their highlight, else the
// section's own background, else the site's), with the nearest readable shade.

const site = createDefaultTokens().colors;
const AA = CONTRAST_REQUIREMENTS.text;
const target = {
  sectionId: "s1",
  path: "heading",
  start: 0,
  end: 6,
  text: "Design",
};

describe("runContrast", () => {
  it("is nothing for words with no colour and no highlight, or that read well", () => {
    expect(runContrast({}, undefined, site)).toBeNull();
    expect(runContrast({ bold: true }, undefined, site)).toBeNull();
    expect(runContrast({ color: site.text }, undefined, site)).toBeNull();
  });

  it("measures a faint colour on the site background and suggests the nearest shade that reads", () => {
    const found = runContrast({ color: "#c0c0c0" }, undefined, site)!;
    expect(found.background).toBe(site.background);
    expect(found.ratio).toBeCloseTo(contrastRatio("#c0c0c0", site.background));
    expect(found.required).toBe(AA);
    expect(found.suggestion).toBe(
      adjustShade("#c0c0c0", site.background, AA).hex,
    );
  });

  it("measures against the highlight first, then the section's own background", () => {
    const onHighlight = runContrast(
      { color: "#fde047", highlight: "#fef9c3" },
      { backgroundColor: "#000000" },
      site,
    )!;
    expect(onHighlight.background).toBe("#fef9c3");
    // A highlight with no colour: the section's (or site's) text on the highlight.
    const textOnHighlight = runContrast(
      { highlight: "#1e293b" },
      { textColor: "#334155" },
      site,
    )!;
    expect(textOnHighlight.foreground).toBe("#334155");
    expect(textOnHighlight.background).toBe("#1e293b");
    const onSection = runContrast(
      { color: "#333333" },
      { backgroundColor: "#111111" },
      site,
    )!;
    expect(onSection.background).toBe("#111111");
  });
});

describe("the panel", () => {
  const panel = (runs = [{ start: 0, end: 6, color: "#c0c0c0" }]) => {
    const onPatch = vi.fn();
    const view = render(
      <TextStylePanel
        target={target}
        runs={runs}
        textLength={27}
        siteColors={site}
        sectionStyle={undefined}
        onPatch={onPatch}
      />,
    );
    return { onPatch, ...view };
  };

  it("says the words are hard to read, with the ratio, and offers the readable shade", () => {
    const { onPatch } = panel();
    const suggestion = adjustShade("#c0c0c0", site.background, AA).hex;
    expect(
      screen.getByText(/selected text is hard to read on its background/i)
        .textContent,
    ).toMatch(/needs 4\.5:1/);
    fireEvent.click(
      screen.getByRole("button", { name: `Use ${suggestion} for the Text` }),
    );
    expect(onPatch).toHaveBeenCalledWith({ color: suggestion });
  });

  it("says nothing when the words read well", () => {
    panel([{ start: 0, end: 6, color: site.text }]);
    expect(screen.queryByText(/hard to read/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Use #/ })).toBeNull();
  });

  it("passes axe with the warning showing", async () => {
    const { container } = panel();
    await expectNoA11yViolations(container);
  });
});

describe("the typing hint", () => {
  const show = (path: string) =>
    render(
      <TextStylePanel
        target={{ ...target, path }}
        runs={[]}
        textLength={27}
        siteColors={site}
        onPatch={vi.fn()}
      />,
    );

  it("says how Enter works for the chosen text", () => {
    show("body");
    expect(screen.getByText(/Enter starts a new paragraph/)).toBeTruthy();
  });

  it("says Enter finishes a one-line text", () => {
    show("heading");
    expect(screen.getByText(/Enter or clicking away finishes/)).toBeTruthy();
    expect(screen.queryByText(/new paragraph/)).toBeNull();
  });
});
