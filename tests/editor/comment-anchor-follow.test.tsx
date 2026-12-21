import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommentAnchor } from "@/editor/CommentAnchor";
import { HEADER_SELECTION } from "@/editor/preview-dom";

// The box follows the highlighted words; if those are removed, it stays
// below the remembered paragraph. jsdom has no layout, so edges are faked.

let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => vi.unstubAllGlobals());

function nextFrames(count: number) {
  for (let i = 0; i < count; i++) {
    const run = frames;
    frames = [];
    act(() => run.forEach((cb) => cb(0)));
  }
}

const HTML = (text: string) =>
  `<header class="site-header"><p>${text}</p></header>`;

function setup() {
  const frame = createRef<HTMLIFrameElement>();
  const iframe = document.createElement("iframe");
  const pane = document.createElement("div");
  pane.append(iframe);
  document.body.append(pane);
  (frame as { current: HTMLIFrameElement }).current = iframe;
  const doc = iframe.contentDocument!;
  let bottom = 100;
  const rect = (top: number, end: number) =>
    ({
      top,
      bottom: end,
      left: 10,
      right: 400,
      width: 390,
      height: end - top,
    }) as DOMRect;
  /** Gives the elements of the current page their fake edges. */
  const layout = () => {
    const p = doc.querySelector("p");
    if (p) p.getBoundingClientRect = () => rect(bottom - 24, bottom);
    const section = doc.querySelector("header.site-header");
    if (section) section.getBoundingClientRect = () => rect(0, 400);
  };
  doc.body.innerHTML = HTML("At qwrqwert, we specialize in providing");
  layout();
  iframe.getBoundingClientRect = () => ({ top: 0, left: 0 }) as DOMRect;
  pane.getBoundingClientRect = () => ({ top: 0, left: 0 }) as DOMRect;
  Object.defineProperty(pane, "clientWidth", { value: 800 });
  return {
    frame,
    pane,
    doc,
    layout,
    move: (to: number) => {
      bottom = to;
    },
  };
}

function mount(ctx: ReturnType<typeof setup>) {
  const { container } = render(
    <CommentAnchor
      frame={ctx.frame}
      plan={{ main: [], footers: [] } as never}
      sectionId={HEADER_SELECTION}
      text="wert, we specialize in p"
    >
      <p>box</p>
    </CommentAnchor>,
    { container: ctx.pane },
  );
  return container.querySelector("[data-anchored]") as HTMLElement;
}

describe("CommentAnchor", () => {
  it("positions the box below the highlighted words, not the start of their paragraph", () => {
    const ctx = setup();
    const win = ctx.doc.defaultView!;
    const lastLine = {
      left: 280,
      right: 360,
      top: 40,
      bottom: 60,
      width: 80,
      height: 20,
    } as DOMRect;
    win.Range.prototype.getClientRects = () =>
      [lastLine] as unknown as DOMRectList;
    const holder = mount(ctx);
    nextFrames(2);
    expect(parseFloat(holder.style.left)).toBe(280);
    expect(parseFloat(holder.style.top)).toBe(70);
  });

  it("follows the words when they move without a scroll or a resize", () => {
    const ctx = setup();
    const holder = mount(ctx);
    nextFrames(2);
    expect(parseFloat(holder.style.top)).toBe(110);
    // A picture loads above: the words move down. No event is fired.
    ctx.move(340);
    nextFrames(2);
    expect(parseFloat(holder.style.top)).toBe(350);
  });

  it("stays under the paragraph when the commented words are deleted", () => {
    const ctx = setup();
    const holder = mount(ctx);
    nextFrames(2);
    expect(parseFloat(holder.style.top)).toBe(110);
    // The person selects the words and presses Delete: they are no longer on
    // the page, so they cannot be found. The box must not jump to the top of
    // the section, which would cover the text.
    ctx.doc.querySelector("p")!.textContent = "At qwrq";
    nextFrames(3);
    expect(parseFloat(holder.style.top)).toBe(110);
  });

  it("stays under the paragraph when the page is written again without the words", () => {
    const ctx = setup();
    const holder = mount(ctx);
    nextFrames(2);
    ctx.doc.body.innerHTML = HTML("At qwrq");
    ctx.layout();
    nextFrames(3);
    expect(parseFloat(holder.style.top)).toBe(110);
  });

  it("keeps its last place when the paragraph itself is gone", () => {
    const ctx = setup();
    const holder = mount(ctx);
    nextFrames(2);
    ctx.doc.querySelector("p")!.remove();
    nextFrames(3);
    expect(parseFloat(holder.style.top)).toBe(110);
  });
});
