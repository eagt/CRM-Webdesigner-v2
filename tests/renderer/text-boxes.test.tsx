import { describe, expect, it } from "vitest";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { editedSpec, fixtureSpec } from "./helpers";

// X.17: a text with a box is drawn inside a span that sets its width and the
// space around it. A site without boxes is drawn as before. No script.

const sectionCss = readSectionCss();
const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const PRIVATE = /[-]/;

function withBoxes(textBoxes: unknown) {
  return editedSpec("valid-studio", (raw) => {
    const spec = raw as unknown as {
      pages: { sections: { textBoxes?: unknown }[] }[];
    };
    spec.pages[0].sections[0].textBoxes = textBoxes;
  });
}
const heading = (doc: Document) => doc.querySelector("h1, h2")!;

describe("a section with no boxes", () => {
  it("is drawn as before", () => {
    const html = renderPageHtml(fixtureSpec("valid-studio"), "", {
      sectionCss,
    });
    expect(html).not.toMatch(PRIVATE);
    expect(parse(html).querySelector("[data-text-box]")).toBeNull();
  });
});

describe("a section with boxes", () => {
  const text = (
    fixtureSpec("valid-studio").pages[0].sections[0]!.content as {
      heading: string;
    }
  ).heading;

  it("wraps the text in a box with its width and spaces, and keeps the text whole", () => {
    const html = renderPageHtml(
      withBoxes({ heading: { width: 60, above: 16, below: 48 } }),
      "",
      { sectionCss },
    );
    expect(html).not.toMatch(PRIVATE);
    const h = heading(parse(html));
    expect(h.textContent).toBe(text);
    const box = h.querySelector("span[data-text-box]") as HTMLElement;
    expect(box.textContent).toBe(text);
    expect(box.className).toContain("section-textbox--w-60");
    expect(box.className).toContain("section-textbox--above-16");
    expect(box.className).toContain("section-textbox--below-48");
  });

  it("writes no width variable when only the spaces are set", () => {
    const html = renderPageHtml(withBoxes({ heading: { above: 8 } }), "", {
      sectionCss,
    });
    const box = heading(parse(html)).querySelector(
      "span[data-text-box]",
    ) as HTMLElement;
    expect(box.className).not.toContain("--w-");
    expect(box.className).toContain("section-textbox--above-8");
  });

  it("writes a negative space as its own class, so a text can be pulled up into the block above", () => {
    const html = renderPageHtml(
      withBoxes({ heading: { above: -16, below: -8 } }),
      "",
      { sectionCss },
    );
    const box = heading(parse(html)).querySelector(
      "span[data-text-box]",
    ) as HTMLElement;
    expect(box.className).toContain("section-textbox--above-n16");
    expect(box.className).toContain("section-textbox--below-n8");
    expect(box.className).not.toContain("--above--");
    for (const rule of [
      /\.section-textbox--above-n16\s*\{[^}]*margin-block-start:\s*calc\(-1 \* var\(--space-16\)\)/,
      /\.section-textbox--below-n8\s*\{[^}]*margin-block-end:\s*calc\(-1 \* var\(--space-8\)\)/,
    ]) {
      expect(sectionCss.join("\n")).toMatch(rule);
    }
  });

  it("boxes each paragraph of a long text on its own", () => {
    const html = renderPageHtml(
      editedSpec("valid-studio", (raw) => {
        const spec = raw as unknown as {
          pages: {
            sections: {
              type: string;
              content: Record<string, unknown>;
              textBoxes?: unknown;
            }[];
          }[];
        };
        const about = spec.pages
          .flatMap((p) => p.sections)
          .find((s) => s.type === "about")!;
        about.content.body = "First paragraph.\n\nSecond paragraph.";
        about.textBoxes = { body: { width: 50 } };
      }),
      "",
      { sectionCss },
    );
    const boxes = [...parse(html).querySelectorAll("span[data-text-box]")];
    expect(boxes.map((b) => b.textContent)).toEqual([
      "First paragraph.",
      "Second paragraph.",
    ]);
    expect(html).not.toMatch(PRIVATE);
  });

  it("keeps styled words inside the box", () => {
    const html = renderPageHtml(
      editedSpec("valid-studio", (raw) => {
        const spec = raw as unknown as {
          pages: { sections: Record<string, unknown>[] }[];
        };
        const s = spec.pages[0].sections[0]!;
        s.textBoxes = { heading: { width: 70 } };
        s.textStyles = { heading: [{ start: 0, end: 3, bold: true }] };
      }),
      "",
      { sectionCss },
    );
    const h = heading(parse(html));
    expect(h.textContent).toBe(text);
    expect(
      h.querySelector("span[data-text-box] span[data-text-run]"),
    ).not.toBeNull();
  });

  it("the stylesheet gives the box its width, and full width under 640px", () => {
    const html = renderPageHtml(withBoxes({ heading: { width: 60 } }), "", {
      sectionCss,
    });
    const css = html.match(/<style[^>]*>([\s\S]*?)<\/style>/g)!.join("");
    expect(css).toContain(".section-textbox");
    expect(css).toContain(".section-textbox--w-60");
    expect(css).toMatch(
      /@media \(min-width: 640px\)[^{]*\{[^}]*\.section-textbox/,
    );
  });
});
