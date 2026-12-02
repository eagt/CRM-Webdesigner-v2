import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TextStylePanel } from "@/editor/TextStylePanel";
import { fixtureSpec } from "../renderer/helpers";

// The panels column scrolls on its own. Choosing words must bring the word
// style box into view, or the person finds only the section's colour box and
// changes the whole section.

const colours = fixtureSpec("valid-studio").design.tokens.colors;
const target = (path: string) => ({
  sectionId: "s1",
  path,
  start: 2,
  end: 6,
  text: "word",
});
const panel = (path: string) => (
  <TextStylePanel
    target={target(path)}
    runs={[]}
    textLength={20}
    siteColors={colours}
    onPatch={() => {}}
  />
);

afterEach(() => vi.restoreAllMocks());

// It scrolls that column only, never the page: at widths where the column
// does not scroll by itself, scrolling the page would move the preview under
// the person's cursor, and the second click of a double click on a word would
// land in the panel instead (found by the e2e double-click test).

/** A panels column that scrolls by itself, with the box 300px below its top. */
function inColumn(path: string) {
  const column = document.createElement("div");
  column.style.overflowY = "auto";
  document.body.append(column);
  vi.spyOn(column, "getBoundingClientRect").mockReturnValue({
    top: 100,
  } as DOMRect);
  vi.spyOn(
    HTMLFieldSetElement.prototype,
    "getBoundingClientRect",
  ).mockReturnValue({ top: 400 } as DOMRect);
  const view = render(panel(path), { container: column });
  return { column, view };
}

describe("the selected-text style box", () => {
  afterEach(() => document.body.replaceChildren());

  it("brings itself to the top of a panels column that scrolls by itself", () => {
    const { column } = inColumn("heading");
    expect(column.scrollTop).toBe(300);
  });

  it("scrolls again for a different text, not for a new selection in the same one", () => {
    const { column, view } = inColumn("heading");
    column.scrollTop = 0;
    view.rerender(panel("heading"));
    expect(column.scrollTop).toBe(0);
    view.rerender(panel("subheading"));
    expect(column.scrollTop).toBe(300);
  });

  it("never scrolls the page when no column scrolls by itself", () => {
    const intoView = vi.fn();
    Element.prototype.scrollIntoView = intoView;
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    render(panel("heading"));
    expect(intoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(document.documentElement.scrollTop).toBe(0);
  });
});

describe("the highlight colour of the selected text", () => {
  it("is asked for and sent as a highlight, not a text colour", async () => {
    const { fireEvent, screen } = await import("@testing-library/react");
    Element.prototype.scrollIntoView = vi.fn();
    const onPatch = vi.fn();
    render(
      <TextStylePanel
        target={target("heading")}
        runs={[]}
        textLength={20}
        siteColors={colours}
        onPatch={onPatch}
      />,
    );
    fireEvent.change(
      screen.getByRole("textbox", {
        name: "Highlight colour of the selected text",
      }),
      { target: { value: "#fde047" } },
    );
    expect(onPatch).toHaveBeenCalledWith({ highlight: "#fde047" });
  });
});
