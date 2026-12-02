import { describe, expect, it } from "vitest";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { editedSpec, fixtureSpec } from "./helpers";

// P3.17: styled texts and words are drawn as spans inside the text they belong
// to; nothing else about the page changes, and an export needs no script.

const sectionCss = readSectionCss();
const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const PRIVATE = /[-]/;

function withRuns(textStyles: unknown) {
  return editedSpec("valid-studio", (raw) => {
    const spec = raw as unknown as {
      pages: { sections: { textStyles?: unknown }[] }[];
    };
    spec.pages[0].sections[0].textStyles = textStyles;
  });
}
const heading = (doc: Document) => doc.querySelector("h1, h2")!;

describe("a section with no text styles", () => {
  it("is drawn as before: no span of a run, no private character", () => {
    const html = renderPageHtml(fixtureSpec("valid-studio"), "", {
      sectionCss,
    });
    expect(html).not.toMatch(PRIVATE);
    expect(parse(html).querySelector("[data-text-run]")).toBeNull();
  });
});

describe("a section with text styles", () => {
  const text = (
    fixtureSpec("valid-studio").pages[0].sections[0]!.content as {
      heading: string;
    }
  ).heading;

  it("wraps the chosen words in a span with their colour, and keeps the text whole", () => {
    const html = renderPageHtml(
      withRuns({
        heading: [{ start: 0, end: 6, color: "#10d59a", bold: true }],
      }),
      "",
      { sectionCss },
    );
    expect(html).not.toMatch(PRIVATE);
    const h = heading(parse(html));
    expect(h.textContent).toBe(text);
    const span = h.querySelector("span[data-text-run]") as HTMLElement;
    expect(span.textContent).toBe(text.slice(0, 6));
    expect(span.style.color).toBe("rgb(16, 213, 154)");
    expect(span.className).toContain("text-run--bold");
  });

  it("draws a highlight as the background of the chosen words only", () => {
    const html = renderPageHtml(
      withRuns({ heading: [{ start: 0, end: 6, highlight: "#fde047" }] }),
      "",
      { sectionCss },
    );
    const h = heading(parse(html));
    expect(h.textContent).toBe(text);
    const span = h.querySelector("span[data-text-run]") as HTMLElement;
    expect(span.textContent).toBe(text.slice(0, 6));
    expect(span.style.backgroundColor).toBe("rgb(253, 224, 71)");
  });

  it("styles a whole text with a run over all of it, with a size and a font", () => {
    const html = renderPageHtml(
      withRuns({
        heading: [
          {
            start: 0,
            end: text.length,
            size: "2xl",
            font: { family: "Lora", source: "google" },
          },
        ],
      }),
      "",
      { sectionCss },
    );
    const span = heading(parse(html)).querySelector(
      "span[data-text-run]",
    ) as HTMLElement;
    expect(span.className).toContain("text-run--size-2xl");
    expect(span.style.fontFamily).toContain("Lora");
    expect(html).toContain("family=Lora");
  });

  it("ignores a run outside the text, and a path that is not there", () => {
    const html = renderPageHtml(
      withRuns({
        heading: [{ start: 500, end: 600, bold: true }],
        nothing: [{ start: 0, end: 2, bold: true }],
      }),
      "",
      { sectionCss },
    );
    expect(html).not.toMatch(PRIVATE);
    expect(parse(html).querySelector("[data-text-run]")).toBeNull();
  });

  it("two runs of one text are two spans", () => {
    const html = renderPageHtml(
      withRuns({
        heading: [
          { start: 0, end: 3, bold: true },
          { start: 4, end: 8, color: "#b91c1c" },
        ],
      }),
      "",
      { sectionCss },
    );
    expect(
      heading(parse(html)).querySelectorAll("span[data-text-run]"),
    ).toHaveLength(2);
  });
});
