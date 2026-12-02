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

describe("the selected-text style box", () => {
  it("scrolls into view when words are chosen", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(panel("heading"));
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("scrolls again for a different text, not for a new selection in the same one", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { rerender } = render(panel("heading"));
    rerender(panel("heading"));
    expect(scroll).toHaveBeenCalledTimes(1);
    rerender(panel("subheading"));
    expect(scroll).toHaveBeenCalledTimes(2);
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
