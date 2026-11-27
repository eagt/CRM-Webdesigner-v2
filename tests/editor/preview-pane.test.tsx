import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// P4.1: what the frame does with the document it shows: a link to another
// page becomes a selection, every other link does nothing, the selected
// section is outlined, and focus is not lost when the frame reloads.
//
// jsdom does not load an iframe's `srcdoc`, so `loaded()` does what a browser
// does: it writes the frame's `srcdoc` into its document and fires `load`.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");

// jsdom has no layout, so it has no `scrollIntoView` (the frame has a window of
// its own, so the stand-in goes on that window's elements).
const scrollIntoView = vi.fn();
afterEach(() => {
  scrollIntoView.mockClear();
});

function pane(overrides: Partial<Parameters<typeof PreviewPane>[0]> = {}) {
  const onOpenPage = vi.fn();
  const props = {
    spec: studio,
    slug: "",
    pageTitle: studio.pages[0].title,
    sectionCss,
    selectedSectionId: null as string | null,
    onOpenPage,
    ...overrides,
  };
  const view = render(<PreviewPane {...props} />);
  return { ...view, props, onOpenPage };
}

const frame = () => screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
/** What the browser does when the frame's `srcdoc` changes: load it, then fire `load`. */
const loaded = (): Document => {
  const doc = frame().contentDocument as Document;
  doc.open();
  doc.write(frame().getAttribute("srcdoc") ?? "");
  doc.close();
  (
    frame().contentWindow as Window & typeof globalThis
  ).Element.prototype.scrollIntoView = scrollIntoView;
  fireEvent.load(frame());
  return doc;
};
const click = (element: Element) => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  act(() => void element.dispatchEvent(event));
  return event;
};

describe("the preview frame", () => {
  it("loads the page's document", () => {
    pane();
    const doc = loaded();
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
  });

  it("turns a link to another page of the site into 'open that page'", () => {
    const { onOpenPage } = pane();
    const doc = loaded();
    const link = doc.querySelector<HTMLAnchorElement>(
      'header nav a[href="/preview/services"]',
    );
    expect(link).not.toBeNull();
    const event = click(link!);
    expect(event.defaultPrevented).toBe(true);
    expect(onOpenPage).toHaveBeenCalledExactlyOnceWith("services");
  });

  it("does nothing for a link to the page already shown, or an outside link, but never lets it navigate", () => {
    const { onOpenPage } = pane();
    const doc = loaded();
    const home = doc.querySelector<HTMLAnchorElement>(
      'header a[href="/preview"]',
    );
    const outside = doc.createElement("a");
    outside.setAttribute("href", "https://example.com/");
    const mail = doc.createElement("a");
    mail.setAttribute("href", "mailto:hello@example.com");
    doc.body.append(outside, mail);
    for (const link of [home!, outside, mail]) {
      expect(click(link).defaultPrevented).toBe(true);
    }
    expect(onOpenPage).not.toHaveBeenCalled();
  });

  it("leaves a link inside the same page (the skip link) alone", () => {
    const { onOpenPage } = pane();
    const doc = loaded();
    const skip = doc.querySelector(".skip-link");
    expect(skip?.getAttribute("href")).toBe("#main");
    expect(click(skip!).defaultPrevented).toBe(false);
    expect(onOpenPage).not.toHaveBeenCalled();
  });

  it("outlines the selected section, and moves the outline when the selection changes", () => {
    const [first, second] = studio.pages[0].sections;
    const { rerender, props } = pane({ selectedSectionId: first.id });
    const doc = loaded();
    const selected = () =>
      [...doc.querySelectorAll("[data-editor-selected]")].map(
        (el) => el.querySelector("[id$='-heading']")?.id,
      );
    expect(selected()).toEqual([`${first.id}-heading`]);
    // Showing the page does not scroll (the person has not asked for it)...
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(<PreviewPane {...props} selectedSectionId={second.id} />);
    expect(selected()).toEqual([`${second.id}-heading`]);
    // ...choosing another section does.
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    rerender(<PreviewPane {...props} selectedSectionId={null} />);
    expect(selected()).toEqual([]);
  });

  it("shows another page when the slug changes, and outlines nothing from the old one", () => {
    const { rerender, props } = pane({
      selectedSectionId: studio.pages[0].sections[0].id,
    });
    loaded();
    rerender(
      <PreviewPane
        {...props}
        slug="services"
        pageTitle={studio.pages[1].title}
        selectedSectionId={null}
      />,
    );
    const doc = loaded();
    expect(doc.title).toContain(studio.pages[1].title);
    expect(doc.querySelectorAll("[data-editor-selected]")).toHaveLength(0);
  });

  it("puts focus back on the frame after a followed link reloads it", () => {
    const { rerender, props } = pane();
    const doc = loaded();
    click(doc.querySelector('header nav a[href="/preview/services"]')!);
    rerender(
      <PreviewPane
        {...props}
        slug="services"
        pageTitle={studio.pages[1].title}
      />,
    );
    loaded();
    expect(document.activeElement).toBe(frame());
  });
});
