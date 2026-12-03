import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// P3.20b: a long text typed on the preview keeps its paragraphs. The about
// section's body is two paragraphs, drawn as two <p> beside the heading, with
// no element of their own, so it could not be typed in on the page at all.
// Now a paragraph is edited on its own, and only its stretch of the text
// changes.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const about = studio.pages[0].sections.find((s) => s.type === "about")!;
const body = (about.content as { body: string }).body;
const hero = studio.pages[0].sections.find((s) => s.type === "hero")!;
const [first, second] = body.split("\n\n") as [string, string];

function pane(onEditText = vi.fn(() => true), onTextTarget = vi.fn()) {
  render(
    <PreviewPane
      spec={studio}
      slug=""
      pageTitle={studio.pages[0].title}
      sectionCss={sectionCss}
      selectedSectionId={null}
      onOpenPage={vi.fn()}
      onSelectSection={vi.fn()}
      onEditText={onEditText}
      onTextTarget={onTextTarget}
    />,
  );
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  const doc = frame.contentDocument as Document;
  doc.open();
  doc.write(frame.getAttribute("srcdoc") ?? "");
  doc.close();
  (
    frame.contentWindow as Window & typeof globalThis
  ).Element.prototype.scrollIntoView = vi.fn();
  fireEvent.load(frame);
  return { doc, onEditText, onTextTarget };
}

const click = (element: Element) =>
  act(
    () =>
      void element.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      ),
  );
const leave = (element: Element) =>
  act(
    () =>
      void element.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
  );
const key = (element: Element, init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => void element.dispatchEvent(event));
  return event;
};
const paragraph = (doc: Document, text: string) =>
  [...doc.querySelectorAll("p")].find((p) => p.textContent === text)!;

describe("a long text typed on the preview", () => {
  it("edits one paragraph and keeps the others when it is changed", () => {
    const { doc, onEditText } = pane();
    const p = paragraph(doc, second);
    click(p);
    expect(p.getAttribute("contenteditable")).toBe("plaintext-only");
    p.textContent = "Today we work with everyone.";
    leave(p);
    expect(onEditText).toHaveBeenCalledWith(
      about.id,
      ["body"],
      `${first}\n\nToday we work with everyone.`,
    );
  });

  it("turns a new line typed in a paragraph into a new paragraph", () => {
    const { doc, onEditText } = pane();
    const p = paragraph(doc, first);
    click(p);
    p.textContent = "We started in 2014.\nAbove a bakery.";
    leave(p);
    expect(onEditText).toHaveBeenCalledWith(
      about.id,
      ["body"],
      `We started in 2014.\n\nAbove a bakery.\n\n${second}`,
    );
  });

  it("sends nothing when only clicked, and Escape brings the paragraph back", () => {
    const { doc, onEditText } = pane();
    const p = paragraph(doc, second);
    click(p);
    leave(p);
    expect(onEditText).not.toHaveBeenCalled();

    click(p);
    p.textContent = "Gone";
    key(p, { key: "Escape" });
    expect(p.textContent).toBe(second);
    expect(onEditText).not.toHaveBeenCalled();
  });

  it("lets Enter start a new paragraph; Ctrl+Enter or Cmd+Enter finishes", () => {
    const { doc } = pane();
    const editable = paragraph(doc, second);
    click(editable);
    expect(key(editable, { key: "Enter" }).defaultPrevented).toBe(false);
    expect(
      key(editable, { key: "Enter", ctrlKey: true }).defaultPrevented,
    ).toBe(true);
  });

  it("reports selected words at their place in the stored text, paragraphs counted", () => {
    const { doc, onTextTarget } = pane();
    const p = paragraph(doc, second);
    click(p);
    const range = doc.createRange();
    range.setStart(p.firstChild!, 0);
    range.setEnd(p.firstChild!, 5);
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);
    act(() => void doc.dispatchEvent(new Event("selectionchange")));
    const target = onTextTarget.mock.calls.at(-1)![0];
    expect(target.text).toBe(second.slice(0, 5));
    expect(body.slice(target.start, target.end)).toBe(second.slice(0, 5));
  });
});

describe("a one-line text typed on the preview", () => {
  it("finishes on Enter, as before", () => {
    const { doc } = pane();
    const heading = doc.getElementById(`${hero.id}-heading`)!;
    click(heading);
    expect(key(heading, { key: "Enter" }).defaultPrevented).toBe(true);
  });
});
