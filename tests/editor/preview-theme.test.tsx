import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { renderPreviewDocument } from "@/editor/preview-document";
import { addDarkTheme } from "@/editor/token-transforms";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P3.20a: the preview shows a site with a dark theme in either theme. The
// frame runs no script, so the editor sets the page's theme itself.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const added = addDarkTheme(studio);
const withDark: SiteSpec = added.ok ? added.spec : studio;

const htmlTag = () =>
  (
    (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
      "srcdoc",
    ) ?? ""
  ).match(/<html[^>]*>/)?.[0] ?? "";
const toggle = () =>
  screen.queryByRole("button", { name: "Show the Dark Theme" });

describe("renderPreviewDocument", () => {
  it("writes the chosen theme on the page, and nothing when none is chosen", () => {
    const dark = renderPreviewDocument(withDark, "", sectionCss, {
      theme: "dark",
    }).html;
    expect(dark).toMatch(/<html[^>]*data-theme="dark"/);
    const plain = renderPreviewDocument(withDark, "", sectionCss).html;
    expect(plain).not.toMatch(/<html[^>]*data-theme/);
  });
});

describe("the preview's theme", () => {
  it("offers no switch for a site with one theme", () => {
    render(<EditorShell spec={studio} sectionCss={sectionCss} />);
    expect(toggle()).toBeNull();
  });

  it("switches the preview between light and dark, says so, and keeps the button's name", () => {
    render(<EditorShell spec={withDark} sectionCss={sectionCss} />);
    const button = toggle()!;
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(htmlTag()).toContain('data-theme="light"');

    fireEvent.click(button);
    expect(toggle()!.getAttribute("aria-pressed")).toBe("true");
    expect(htmlTag()).toContain('data-theme="dark"');
    expect(screen.getByRole("status").textContent).toMatch(
      /preview shows the dark theme/i,
    );

    fireEvent.click(toggle()!);
    expect(toggle()!.getAttribute("aria-pressed")).toBe("false");
    expect(htmlTag()).toContain('data-theme="light"');
    expect(screen.getByRole("status").textContent).toMatch(
      /preview shows the light theme/i,
    );
  });

  it("passes axe with the switch on", async () => {
    const { container } = render(
      <EditorShell spec={withDark} sectionCss={sectionCss} />,
    );
    fireEvent.click(toggle()!);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});
