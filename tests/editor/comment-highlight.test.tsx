import { describe, expect, it, vi } from "vitest";
import { findQuoteRange, showQuote } from "@/editor/comment-highlight";

// The words a comment is about are marked in the preview without changing the
// page (the CSS Custom Highlight API), so typing on the page is not disturbed.

function page(html: string) {
  return new DOMParser().parseFromString(
    `<html><body>${html}</body></html>`,
    "text/html",
  );
}

describe("findQuoteRange", () => {
  it("finds words inside one text", () => {
    const doc = page(
      "<section><p>We deliver reliability and speed.</p></section>",
    );
    const range = findQuoteRange(doc.querySelector("section")!, "and speed")!;
    expect(range.toString()).toBe("and speed");
  });

  it("finds words across tags and collapsed white space", () => {
    const doc = page(
      "<section><p>We are <b>very\n   committed</b> to   you.</p></section>",
    );
    const range = findQuoteRange(
      doc.querySelector("section")!,
      "very committed to you.",
    )!;
    expect(range.toString().replace(/\s+/g, " ")).toBe(
      "very committed to you.",
    );
  });

  it("returns null when the words are no longer there", () => {
    const doc = page("<section><p>Changed words</p></section>");
    expect(findQuoteRange(doc.querySelector("section")!, "meets")).toBeNull();
  });

  it("skips script and style text", () => {
    const doc = page("<section><style>meets{}</style><p>x</p></section>");
    expect(findQuoteRange(doc.querySelector("section")!, "meets")).toBeNull();
  });
});

describe("showQuote", () => {
  function frame() {
    const doc = page("<section><p>Hello there</p></section>");
    const set = vi.fn();
    const remove = vi.fn();
    class FakeHighlight {
      constructor(public range: Range) {}
    }
    Object.defineProperty(doc, "defaultView", {
      value: {
        CSS: { highlights: { set, delete: remove } },
        Highlight: FakeHighlight,
      },
    });
    return { doc, set, remove };
  }

  it("marks the range, with a style written once and only hex colours", () => {
    const { doc, set } = frame();
    const range = findQuoteRange(doc.querySelector("section")!, "Hello")!;
    showQuote(doc, range, "#1d4ed8");
    showQuote(doc, range, "#1d4ed8");
    expect(set).toHaveBeenCalledTimes(2);
    expect(set.mock.calls[0][0]).toBe("editor-comment-quote");
    expect(
      doc.querySelectorAll("style#editor-comment-quote-style"),
    ).toHaveLength(1);
    expect(
      doc.querySelector("style#editor-comment-quote-style")!.textContent,
    ).toContain("#1d4ed8");
  });

  it("never writes a colour that is not hex into the page", () => {
    const { doc } = frame();
    const range = findQuoteRange(doc.querySelector("section")!, "Hello")!;
    showQuote(doc, range, "red; background:url(//evil.example)");
    expect(doc.head.innerHTML).not.toContain("evil");
  });

  it("clears the mark with null", () => {
    const { doc, remove } = frame();
    showQuote(doc, null, "#1d4ed8");
    expect(remove).toHaveBeenCalledWith("editor-comment-quote");
  });

  it("does nothing where the browser has no highlight support", () => {
    const doc = page("<section><p>Hello</p></section>");
    const range = findQuoteRange(doc.querySelector("section")!, "Hello")!;
    expect(() => showQuote(doc, range, "#1d4ed8")).not.toThrow();
  });
});
