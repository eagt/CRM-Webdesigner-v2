import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// The editor uses the whole width on a laptop: lists on the left, the preview
// in the middle, the edit panels (the chosen section, design, ...) on the right.
// The grid lives in `editor.module.css`, one of the three layout files kept in
// UI5.1 (`tests/lint/old-css.test.ts`); jsdom has no layout, so two tests read it.

const studio = fixtureSpec("valid-studio");
const shell = () =>
  render(<EditorShell spec={studio} sectionCss={readSectionCss()} />);

describe("the editor layout", () => {
  it("puts the edit panels in their own region, after the preview", () => {
    shell();
    const sections = screen.getByRole("region", { name: /^Sections on/ });
    fireEvent.click(
      within(sections).getAllByRole("listitem")[0]!.querySelector("button")!,
    );
    const panels = screen.getByRole("complementary", { name: "Edit panels" });
    expect(
      within(panels).getByRole("group", { name: /Style of this section/ }),
    ).toBeTruthy();
    expect(
      within(panels).getByRole("heading", { name: "Design" }),
    ).toBeTruthy();
    expect(panels.contains(sections)).toBe(false);
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(
      preview.compareDocumentPosition(panels) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("lets the comments strip span every column, like the save row", () => {
    const css = readFileSync("src/editor/editor.module.css", "utf8");
    const rule = css.match(/\{[^}]*grid-column:\s*1 \/ -1;/g) ?? [];
    const selectors = css.match(/[^{}]*\{[^}]*grid-column:\s*1 \/ -1;/g) ?? [];
    expect(rule.length).toBeGreaterThan(0);
    expect(selectors.some((s) => s.includes(".commentsStrip"))).toBe(true);
  });

  it("is not capped in width, and has three columns from laptop width", () => {
    const css = readFileSync("src/editor/editor.module.css", "utf8");
    expect(css).not.toMatch(/max-width:\s*var\(--crm-editor-max-width\)/);
    expect(css).toMatch(
      /grid-template-columns:\s*var\(--crm-sidebar-width\)\s+minmax\(0,\s*1fr\)\s+var\(--crm-panel-width\)/,
    );
  });
});
