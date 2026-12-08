import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { setAtPath, type Path } from "@/editor/inline-edit";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// Text typed on the preview reaches the draft (and so the side panel) as it is
// typed, and the frame is not drawn again until the typing is finished.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();
const hero = studio.pages[0]!.sections[0]!;
const heading = (hero.content as { heading: string }).heading;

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

function pane(accepts: (value: string) => boolean = () => true) {
  const onEditText = vi.fn((_id: string, _path: Path, value: string) =>
    accepts(value),
  );
  const element = (spec: SiteSpec) => (
    <PreviewPane
      spec={spec}
      slug=""
      pageTitle={studio.pages[0]!.title}
      sectionCss={sectionCss}
      selectedSectionId={hero.id}
      onOpenPage={vi.fn()}
      onSelectSection={vi.fn()}
      onEditText={onEditText}
    />
  );
  const view = render(element(studio));
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  const doc = frame.contentDocument as Document;
  doc.open();
  doc.write(frame.getAttribute("srcdoc") ?? "");
  doc.close();
  (
    frame.contentWindow as Window & typeof globalThis
  ).Element.prototype.scrollIntoView = vi.fn();
  fireEvent.load(frame);
  const title = doc.querySelector("h1")!;
  const send = (event: Event) => act(() => void title.dispatchEvent(event));
  send(new MouseEvent("click", { bubbles: true, cancelable: true }));
  return {
    title,
    onEditText,
    redraw: (spec: SiteSpec) => view.rerender(element(spec)),
    type: (text: string) => {
      title.textContent = text;
      send(new Event("input", { bubbles: true }));
    },
    leave: () => send(new FocusEvent("focusout", { bubbles: true })),
    escape: () =>
      send(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  };
}

describe("typing on the preview", () => {
  it("sends each change to the draft before the text is left", () => {
    const { type, onEditText } = pane();
    type("New");
    type("New words");
    expect(onEditText.mock.calls.map((call) => call[2])).toEqual([
      "New",
      "New words",
    ]);
  });

  it("does not draw the page again until the typing is finished", () => {
    const { type, leave, redraw, title, onEditText } = pane();
    type("New words");
    redraw(withHeading("Drawn from the draft"));
    expect(title.textContent).toBe("New words");
    leave();
    expect(title.textContent).toBe("Drawn from the draft");
    expect(onEditText).toHaveBeenCalledTimes(1);
  });

  it("Escape puts the old text back, in the draft too", () => {
    const { type, escape, title, onEditText } = pane();
    type("New words");
    escape();
    expect(onEditText).toHaveBeenLastCalledWith(hero.id, ["heading"], heading);
    expect(title.textContent).toBe(heading);
  });

  it("puts the old text back when nothing typed was accepted", () => {
    const { type, leave, title } = pane((value) => value !== "");
    type("");
    leave();
    expect(title.textContent).toBe(heading);
  });
});
