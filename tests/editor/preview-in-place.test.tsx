import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { setAtPath } from "@/editor/inline-edit";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// An edit made in the panels changes the loaded preview in place: loading the
// frame again would jump to the top of the page at every letter typed.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();
const home = studio.pages[0]!;
const hero = home.sections[0]!;

const withHeading = (text: string): SiteSpec => ({
  ...studio,
  pages: studio.pages.map((page) => ({
    ...page,
    sections: page.sections.map((section) =>
      section.id === hero.id
        ? ({
            ...section,
            content: setAtPath(section.content, ["heading"], text),
          } as typeof section)
        : section,
    ),
  })),
});

function pane() {
  const element = (spec: SiteSpec, slug = "") => (
    <PreviewPane
      spec={spec}
      slug={slug}
      pageTitle={home.title}
      sectionCss={sectionCss}
      selectedSectionId={hero.id}
      onOpenPage={vi.fn()}
    />
  );
  const view = render(element(studio));
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  const doc = frame.contentDocument as Document;
  doc.open();
  doc.write(frame.getAttribute("srcdoc") ?? "");
  doc.close();
  const scrolled = vi.fn();
  (
    frame.contentWindow as Window & typeof globalThis
  ).Element.prototype.scrollIntoView = scrolled;
  fireEvent.load(frame);
  scrolled.mockClear();
  return {
    doc,
    scrolled,
    drawn: () => frame.getAttribute("srcdoc") ?? "",
    show: (spec: SiteSpec, slug?: string) => view.rerender(element(spec, slug)),
  };
}

describe("an edit to the page shown in the preview", () => {
  it("changes the loaded page without loading the frame again", () => {
    const { doc, drawn, show } = pane();
    const before = drawn();
    const title = doc.querySelector("h1")!;
    const footer = doc.querySelector("footer")!;
    show(withHeading("Typed in the panel"));
    expect(drawn()).toBe(before);
    expect(doc.querySelector("h1")).toBe(title);
    expect(title.textContent).toBe("Typed in the panel");
    expect(doc.querySelector("footer")).toBe(footer);
    expect(doc.querySelectorAll("[data-editor-selected]")).toHaveLength(1);
  });

  it("scrolls the editor's page only when the order of sections changes", () => {
    const { show, scrolled } = pane();
    show(withHeading("Typed in the panel"));
    expect(scrolled).not.toHaveBeenCalled();
    const [first, second, ...rest] = home.sections;
    show({
      ...studio,
      pages: [
        { ...home, sections: [second!, first!, ...rest] },
        ...studio.pages.slice(1),
      ],
    });
    expect(scrolled).toHaveBeenCalled();
  });

  it("loads the frame for another page", () => {
    const { drawn, show } = pane();
    const before = drawn();
    show(studio, studio.pages[1]!.slug);
    expect(drawn()).not.toBe(before);
  });
});
