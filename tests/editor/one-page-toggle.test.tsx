import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { OnePageToggle } from "@/editor/NavigationPanel";
import { readSectionCss } from "@/renderer/section-css";
import { setLayout } from "@/editor/seo-transforms";
import { fixtureSpec } from "../renderer/helpers";
import { isChecked } from "../helpers/shadcn";

const studio = fixtureSpec("valid-studio");

describe("setLayout", () => {
  it("turns the one-page layout on and off", () => {
    const on = setLayout(studio, "single");
    expect(on.ok && on.spec.meta.layout).toBe("single");
    const off = on.ok ? setLayout(on.spec, "pages") : on;
    expect(off.ok && off.spec.meta.layout).toBe("pages");
  });
});

describe("the one-page box under the page list", () => {
  const panel = (spec = studio) => {
    const onSpec = vi.fn();
    render(<OnePageToggle spec={spec} onSpec={onSpec} announce={() => {}} />);
    return onSpec;
  };

  it("is off for a site with no layout, and turns it on", () => {
    const onSpec = panel();
    const box = screen.getByRole("checkbox", { name: /One-page site/ });
    expect(isChecked(box)).toBe(false);
    fireEvent.click(box);
    expect(onSpec.mock.calls[0]![0].meta.layout).toBe("single");
  });

  it("is on for a one-page site, and turns it off", () => {
    const spec = setLayout(studio, "single");
    const onSpec = panel(spec.ok ? spec.spec : studio);
    const box = screen.getByRole("checkbox", { name: /One-page site/ });
    expect(isChecked(box)).toBe(true);
    fireEvent.click(box);
    expect(onSpec.mock.calls[0]![0].meta.layout).toBe("pages");
  });
});

describe("the one-page box in the editor", () => {
  it("is the first thing in the left column, above Logo", () => {
    render(<EditorShell spec={studio} sectionCss={readSectionCss()} />);
    const box = screen.getByRole("checkbox", { name: /One-page site/ });
    const logo = screen.getByRole("heading", { level: 2, name: "Logo" });
    expect(
      box.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
