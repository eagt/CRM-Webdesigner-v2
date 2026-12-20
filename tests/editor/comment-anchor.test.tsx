import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blockAround, findQuoteRange } from "@/editor/comment-highlight";

// The comment box sits just below the whole text block the words are in (the
// paragraph or heading being edited), whatever its number of lines, so it
// never covers what is being typed. jsdom has no layout: the box is placed by
// `CommentAnchor` from the block's bottom edge; here, which block that is.

function page(html: string) {
  return new DOMParser().parseFromString(
    `<html><body>${html}</body></html>`,
    "text/html",
  );
}

describe("blockAround", () => {
  it("is the whole paragraph the words are in, not the words", () => {
    const doc = page(
      "<section><h2>Our Services</h2><p>At qwrq<b>wert, we</b> specialize in providing</p></section>",
    );
    const section = doc.querySelector("section")!;
    const range = findQuoteRange(section, "wert, we specialize")!;
    expect(blockAround(range, section)?.tagName).toBe("P");
  });

  it("is a heading when the words are in a heading", () => {
    const doc = page("<section><h2>Our Services</h2><p>Text</p></section>");
    const section = doc.querySelector("section")!;
    const range = findQuoteRange(section, "Services")!;
    expect(blockAround(range, section)?.tagName).toBe("H2");
  });

  it("is nothing when the words sit straight in the section", () => {
    const doc = page("<section>Loose words here</section>");
    const section = doc.querySelector("section")!;
    const range = findQuoteRange(section, "Loose words")!;
    expect(blockAround(range, section)).toBeNull();
  });
});

describe("the comment box in the editor", () => {
  it("is placed by the page (a left and a top), not fixed by the stylesheet", () => {
    const css = readFileSync("src/editor/editor.module.css", "utf8");
    const at = css.indexOf("\n.commentAnchor {");
    const rule = css.slice(at, css.indexOf("}", at));
    expect(rule).toMatch(/position:\s*absolute/);
    expect(rule).not.toMatch(/\bbottom:/);
  });
});
