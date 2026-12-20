import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PreviewPane } from "@/editor/PreviewPane";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// The words of the chosen comment are marked in the preview, in the section
// they were read from, without changing the page.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();
const hero = studio.pages[0]!.sections[0]!;

function pane(quote: { sectionId: string; text: string } | null) {
  const element = (q: typeof quote) => (
    <PreviewPane
      spec={studio}
      slug=""
      pageTitle="Home"
      sectionCss={sectionCss}
      selectedSectionId={hero.id}
      quote={q}
      onOpenPage={vi.fn()}
    />
  );
  const view = render(element(quote));
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  const doc = frame.contentDocument as Document;
  doc.open();
  doc.write(frame.getAttribute("srcdoc") ?? "");
  doc.close();
  const set = vi.fn();
  const remove = vi.fn();
  const win = frame.contentWindow as unknown as {
    CSS: unknown;
    Highlight: unknown;
    Element: { prototype: { scrollIntoView: unknown } };
  };
  win.CSS = { highlights: { set, delete: remove } };
  win.Highlight = class {
    constructor(public range: Range) {}
  };
  win.Element.prototype.scrollIntoView = vi.fn();
  fireEvent.load(frame);
  return { set, remove, show: (q: typeof quote) => view.rerender(element(q)) };
}

describe("the chosen comment's words in the preview", () => {
  it("marks the words found in the section", () => {
    const heading = (hero.content as { heading?: string }).heading ?? "";
    const word = heading.split(" ")[0]!;
    const { set } = pane({ sectionId: hero.id, text: word });
    expect(set).toHaveBeenCalled();
    const highlight = set.mock.calls.at(-1)![1] as { range: Range };
    expect(highlight.range.toString()).toBe(word);
  });

  it("marks nothing when the words are gone, and clears an old mark", () => {
    const { set, remove, show } = pane({
      sectionId: hero.id,
      text: "zzz not on the page zzz",
    });
    expect(set).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalled();
    show(null);
    expect(remove).toHaveBeenCalled();
  });
});
