import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { readSectionCss } from "@/renderer/section-css";
import { setLayout } from "@/editor/seo-transforms";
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
  const onSelectSection = vi.fn();
  const props = {
    spec: studio,
    slug: "",
    pageTitle: studio.pages[0].title,
    sectionCss,
    selectedSectionId: null as string | null,
    onOpenPage,
    onSelectSection,
    ...overrides,
  };
  const view = render(<PreviewPane {...props} />);
  return { ...view, props, onOpenPage, onSelectSection };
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

  it("never lets a '#id' button inside a section navigate the frame: it selects the section", () => {
    // P3.27: a hero button that points at the contact section is "#contact".
    // It is not a one-page group, so it used to be left alone and the frame
    // loaded the editor page (a sad-face icon).
    const { onOpenPage, onSelectSection } = pane();
    const doc = loaded();
    const first = studio.pages[0].sections[0];
    const section = doc
      .querySelector(`#${first.id}-heading`)
      ?.closest("section");
    expect(section).not.toBeNull();
    const button = doc.createElement("a");
    button.setAttribute("href", "#contact");
    button.textContent = "Get in touch";
    section!.append(button);
    expect(click(button).defaultPrevented).toBe(true);
    expect(onSelectSection).toHaveBeenCalledWith(first.id);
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

describe("clicking in the preview selects the section under the click", () => {
  const sections = studio.pages[0].sections;

  it("selects the section for a click on its heading, its text or its blank space", () => {
    const { onSelectSection } = pane();
    const doc = loaded();
    for (const section of sections.filter((s) => s.visible)) {
      const root = doc
        .getElementById(`${section.id}-heading`)
        ?.closest("main > *, body > footer");
      if (!root) continue;
      onSelectSection.mockClear();
      click(doc.getElementById(`${section.id}-heading`)!);
      expect(onSelectSection).toHaveBeenCalledWith(section.id);
      onSelectSection.mockClear();
      click(root);
      expect(onSelectSection).toHaveBeenCalledWith(section.id);
    }
  });

  it("selects the section for a click on a button or link inside it, and never follows it", () => {
    const { onSelectSection, onOpenPage } = pane();
    const doc = loaded();
    const link = doc.querySelector("main a")!;
    const event = click(link);
    expect(event.defaultPrevented).toBe(true);
    expect(onSelectSection).toHaveBeenCalledTimes(1);
    expect(onOpenPage).not.toHaveBeenCalled();
  });

  it("still turns a click on the header's page link into 'open that page', and selects nothing", () => {
    const { onSelectSection, onOpenPage } = pane();
    const doc = loaded();
    // A page link in the header that is not the page already shown.
    const other = [...doc.querySelectorAll("header nav a")].find(
      (a) => a.getAttribute("aria-current") !== "page",
    )!;
    click(other);
    expect(onOpenPage).toHaveBeenCalledTimes(1);
    expect(onSelectSection).not.toHaveBeenCalled();
  });

  it("selects nothing for a click on the header or the page background", () => {
    const { onSelectSection } = pane();
    const doc = loaded();
    click(doc.querySelector("header")!);
    click(doc.body);
    expect(onSelectSection).not.toHaveBeenCalled();
  });

  it("works without a handler (the preview of a read-only host)", () => {
    const { onSelectSection } = pane({ onSelectSection: undefined });
    const doc = loaded();
    expect(() => click(doc.querySelector("main *")!)).not.toThrow();
    expect(onSelectSection).not.toHaveBeenCalled();
  });
});

describe("typing straight on the preview", () => {
  const hero = studio.pages[0].sections.find((s) => s.type === "hero")!;
  const headingText = (hero.content as { heading: string }).heading;
  const headingOf = (doc: Document) =>
    doc.getElementById(`${hero.id}-heading`)!;

  it("makes a clicked text editable, and sends the new text when focus leaves it", () => {
    const onEditText = vi.fn(() => true);
    pane({ onEditText });
    const doc = loaded();
    const heading = headingOf(doc);
    click(heading);
    expect(heading.getAttribute("contenteditable")).toBe("plaintext-only");
    heading.textContent = "A new heading";
    act(
      () =>
        void heading.dispatchEvent(
          new FocusEvent("focusout", { bubbles: true }),
        ),
    );
    expect(onEditText).toHaveBeenCalledWith(
      hero.id,
      ["heading"],
      "A new heading",
    );
    expect(heading.hasAttribute("contenteditable")).toBe(false);
  });

  it("sends nothing when the text did not change", () => {
    const onEditText = vi.fn(() => true);
    pane({ onEditText });
    const heading = headingOf(loaded());
    click(heading);
    act(
      () =>
        void heading.dispatchEvent(
          new FocusEvent("focusout", { bubbles: true }),
        ),
    );
    expect(onEditText).not.toHaveBeenCalled();
  });

  it("puts the old text back on Escape and when the edit is refused", () => {
    const onEditText = vi.fn(() => false);
    pane({ onEditText });
    const heading = headingOf(loaded());
    click(heading);
    heading.textContent = "";
    act(
      () =>
        void heading.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
    );
    expect(heading.textContent).toBe(headingText);
    click(heading);
    heading.textContent = "";
    act(
      () =>
        void heading.dispatchEvent(
          new FocusEvent("focusout", { bubbles: true }),
        ),
    );
    expect(onEditText).toHaveBeenCalled();
    expect(heading.textContent).toBe(headingText);
  });

  it("does not make a link or button editable", () => {
    pane({ onEditText: vi.fn(() => true) });
    const doc = loaded();
    const link = doc.querySelector("main a, main button");
    if (link) {
      click(link);
      expect(link.closest("[contenteditable]")).toBeNull();
    }
  });
});

describe("choosing words on the preview to style them", () => {
  const hero = studio.pages[0].sections.find((s) => s.type === "hero")!;
  const text = (hero.content as { heading: string }).heading;
  const headingOf = (doc: Document) =>
    doc.getElementById(`${hero.id}-heading`)!;

  it("reports the whole text when it is clicked", () => {
    const onTextTarget = vi.fn();
    pane({ onEditText: vi.fn(() => true), onTextTarget });
    click(headingOf(loaded()));
    expect(onTextTarget).toHaveBeenLastCalledWith({
      sectionId: hero.id,
      path: "heading",
      start: 0,
      end: text.length,
      text,
    });
  });

  it("reports the words that are selected inside it", () => {
    const onTextTarget = vi.fn();
    pane({ onEditText: vi.fn(() => true), onTextTarget });
    const doc = loaded();
    const heading = headingOf(doc);
    click(heading);
    const range = doc.createRange();
    range.setStart(heading.firstChild!, 2);
    range.setEnd(heading.firstChild!, 6);
    const selection = doc.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    act(() => void doc.dispatchEvent(new Event("selectionchange")));
    expect(onTextTarget).toHaveBeenLastCalledWith({
      sectionId: hero.id,
      path: "heading",
      start: 2,
      end: 6,
      text: text.slice(2, 6),
    });
  });

  it("makes a button label typeable on a double click, and never follows the button", () => {
    const onEditText = vi.fn(() => true);
    pane({ onEditText });
    const doc = loaded();
    const button =
      doc.getElementById(hero.id)?.querySelector("a, button") ??
      doc.querySelector("main a[href], main button");
    if (!button) throw new Error("the fixture's hero has a button");
    const event = new MouseEvent("dblclick", {
      bubbles: true,
      cancelable: true,
    });
    act(() => void button.dispatchEvent(event));
    expect(button.closest("[contenteditable]")).not.toBeNull();
    const again = click(button);
    expect(again.defaultPrevented).toBe(true);
  });
});

describe("a click in the preview does not move the page", () => {
  it("selects the section without scrolling, since the person is looking at it", () => {
    const [first, second] = studio.pages[0].sections;
    // The host answers a click by selecting the section: re-render with it.
    const view = pane({ selectedSectionId: first.id });
    const doc = loaded();
    scrollIntoView.mockClear();
    click(doc.getElementById(`${second.id}-heading`)!);
    view.rerender(
      <PreviewPane {...view.props} selectedSectionId={second.id} />,
    );
    expect(scrollIntoView).not.toHaveBeenCalled();
    // A choice made in the list (no click in the preview) still scrolls.
    view.rerender(<PreviewPane {...view.props} selectedSectionId={first.id} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

describe("a one-page site's header links in the preview", () => {
  it("scrolls to the page's group and never lets the frame navigate", () => {
    const result = setLayout(studio, "single");
    if (!result.ok) throw new Error("setLayout");
    const { onOpenPage } = pane({ spec: result.spec });
    const doc = loaded();
    const links = doc.querySelectorAll<HTMLAnchorElement>(
      "header nav a[href^='#']",
    );
    expect(links.length).toBeGreaterThan(1);
    const event = click(links[1]);
    expect(event.defaultPrevented).toBe(true);
    expect(scrollIntoView).toHaveBeenCalled();
    expect(onOpenPage).toHaveBeenCalledOnce();
  });
});
