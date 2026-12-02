import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OnePageToggle } from "@/editor/NavigationPanel";
import { setLayout } from "@/editor/seo-transforms";
import { fixtureSpec } from "../renderer/helpers";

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
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    expect(onSpec.mock.calls[0]![0].meta.layout).toBe("single");
  });

  it("is on for a one-page site, and turns it off", () => {
    const spec = setLayout(studio, "single");
    const onSpec = panel(spec.ok ? spec.spec : studio);
    const box = screen.getByRole("checkbox", { name: /One-page site/ });
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(box);
    expect(onSpec.mock.calls[0]![0].meta.layout).toBe("pages");
  });
});
