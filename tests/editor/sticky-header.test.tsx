import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StickyHeaderToggle } from "@/editor/NavigationPanel";
import { setStickyHeader } from "@/editor/seo-transforms";
import { renderPageHtml } from "@/renderer/html";
import { siteCss } from "@/renderer";
import { readSectionCss } from "@/renderer/section-css";
import { siteSpecSchema } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { isChecked } from "../helpers/shadcn";

// The header stays at the top while the page scrolls, when the team chooses
// it (`meta.stickyHeader`). Off when absent.

const studio = fixtureSpec("valid-studio");
const on = () => {
  const r = setStickyHeader(studio, true);
  if (!r.ok) throw new Error("setStickyHeader");
  return r.spec;
};

describe("meta.stickyHeader", () => {
  it("is optional and a boolean", () => {
    const raw = JSON.parse(JSON.stringify(studio));
    raw.meta.stickyHeader = true;
    expect(siteSpecSchema.safeParse(raw).success).toBe(true);
    raw.meta.stickyHeader = "yes";
    expect(siteSpecSchema.safeParse(raw).success).toBe(false);
  });
});

describe("setStickyHeader", () => {
  it("turns it on and off", () => {
    expect(on().meta.stickyHeader).toBe(true);
    const off = setStickyHeader(on(), false);
    expect(off.ok && off.spec.meta.stickyHeader).toBe(false);
  });
});

describe("the sticky header box", () => {
  it("is off for a site without the setting, and turns it on", () => {
    const onSpec = vi.fn();
    render(
      <StickyHeaderToggle spec={studio} onSpec={onSpec} announce={() => {}} />,
    );
    const box = screen.getByRole("checkbox", { name: /Sticky navbar/ });
    expect(isChecked(box)).toBe(false);
    fireEvent.click(box);
    expect(onSpec.mock.calls[0]![0].meta.stickyHeader).toBe(true);
  });
});

describe("the drawn header", () => {
  const options = { sectionCss: readSectionCss() };
  it("is marked sticky only when chosen", () => {
    const mark = 'class="site-header site-header--sticky"';
    expect(renderPageHtml(studio, "", options)).not.toContain(mark);
    expect(renderPageHtml(on(), "", options)).toContain(mark);
  });
  it("has a rule in the stylesheet that sticks it with a background", () => {
    const css = siteCss(studio.design.tokens, readSectionCss());
    expect(css).toMatch(/\.site-header--sticky\s*{[^}]*position:\s*sticky/);
  });
});

describe("the sticky box's place", () => {
  it("is in the Navbar style panel, above the navbar background colour", async () => {
    const { HeaderStylePanel } = await import("@/editor/HeaderStylePanel");
    render(
      <HeaderStylePanel
        spec={studio}
        onStyle={() => {}}
        extra={
          <StickyHeaderToggle
            spec={studio}
            onSpec={() => {}}
            announce={() => {}}
          />
        }
      />,
    );
    const box = screen.getByRole("checkbox", { name: /Sticky navbar/ });
    const background = screen.getByText("Navbar background colour");
    expect(
      box.compareDocumentPosition(background) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
