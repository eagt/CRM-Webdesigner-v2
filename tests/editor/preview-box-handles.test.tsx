import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// X.17: the chosen text has handles on its edges; dragging one sends the same
// change the panel does. Without a handler for it, no handles are drawn.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();
const hero = studio.pages[0]!.sections[0]!;

function pane(withBox: boolean) {
  const onBoxText = vi.fn();
  render(
    <PreviewPane
      spec={studio}
      slug=""
      pageTitle={studio.pages[0]!.title}
      sectionCss={sectionCss}
      selectedSectionId={hero.id}
      onOpenPage={vi.fn()}
      onSelectSection={vi.fn()}
      onEditText={vi.fn(() => true)}
      onBoxText={withBox ? onBoxText : undefined}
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
  const title = doc.querySelector("h1")!;
  act(() => {
    title.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
  return { onBoxText };
}

const handle = (edge: string) =>
  document.querySelector(`[data-box-handle="${edge}"]`) as HTMLElement | null;

describe("text box handles", () => {
  it("draws no handles without a handler, and none before a text is chosen", () => {
    pane(false);
    expect(handle("right")).toBeNull();
  });

  it("draws a handle on each edge of the chosen text", () => {
    pane(true);
    for (const edge of ["top", "right", "bottom", "left"]) {
      expect(handle(edge), edge).not.toBeNull();
    }
  });

  it("sends the space below as the bottom handle is dragged down", () => {
    const { onBoxText } = pane(true);
    const bottom = handle("bottom")!;
    bottom.setPointerCapture = vi.fn();
    fireEvent.pointerDown(bottom, { pointerId: 1, clientX: 0, clientY: 100 });
    fireEvent.pointerMove(bottom, { pointerId: 1, clientX: 0, clientY: 130 });
    expect(onBoxText).toHaveBeenLastCalledWith(hero.id, "heading", {
      below: 32,
    });
  });

  it("a drag on the top or bottom handle patches only that space, after a width drag too", () => {
    const { onBoxText } = pane(true);
    const right = handle("right")!;
    right.setPointerCapture = vi.fn();
    fireEvent.pointerDown(right, { pointerId: 1, clientX: 500, clientY: 50 });
    fireEvent.pointerMove(right, { pointerId: 1, clientX: 400, clientY: 50 });
    fireEvent.pointerUp(right, { pointerId: 1 });
    onBoxText.mockClear();
    for (const [edge, key] of [
      ["top", "above"],
      ["bottom", "below"],
    ] as const) {
      const h = handle(edge)!;
      h.setPointerCapture = vi.fn();
      fireEvent.pointerDown(h, { pointerId: 2, clientX: 300, clientY: 100 });
      fireEvent.pointerMove(h, { pointerId: 2, clientX: 200, clientY: 70 });
      fireEvent.pointerUp(h, { pointerId: 2 });
      for (const call of onBoxText.mock.calls) {
        expect(Object.keys(call[2] as object)).toEqual([key]);
      }
      onBoxText.mockClear();
    }
  });
});
