import { describe, expect, it } from "vitest";
import { readEditedText, textMode } from "@/editor/inline-edit";

// P3.20b: a text typed on the preview keeps its paragraphs. The text is read
// back from the page by blocks, line breaks and typed new lines, and a place
// on the page maps to the same place in the stored string.

const make = (html: string) => {
  const element = document.createElement("div");
  element.innerHTML = html;
  return element;
};

describe("textMode", () => {
  it("keeps paragraphs in long texts, lines in an address, one line elsewhere", () => {
    expect(textMode(["body"])).toBe("paragraphs");
    expect(textMode(["items", 2, "description"])).toBe("paragraphs");
    expect(textMode(["address"])).toBe("lines");
    expect(textMode(["heading"])).toBe("single");
    expect(textMode(["primaryButton", "label"])).toBe("single");
  });
});

describe("readEditedText", () => {
  it("reads one paragraph as it is", () => {
    expect(readEditedText(make("Hello there"), "paragraphs").text).toBe(
      "Hello there",
    );
  });

  it("reads paragraphs drawn as <p> with a blank line between them, as stored", () => {
    const element = make("<p>We started in 2014.</p><p>Today we work.</p>");
    expect(readEditedText(element, "paragraphs").text).toBe(
      "We started in 2014.\n\nToday we work.",
    );
  });

  it("turns a new line typed in a long text into a new paragraph, and drops empty ones", () => {
    expect(
      readEditedText(
        make("<p>One\nTwo</p><p></p><p>Three<br>Four</p>"),
        "paragraphs",
      ).text,
    ).toBe("One\n\nTwo\n\nThree\n\nFour");
  });

  it("keeps the lines of an address", () => {
    expect(readEditedText(make("1 Main St<br>Dublin"), "lines").text).toBe(
      "1 Main St\nDublin",
    );
  });

  it("keeps a one-line text on one line", () => {
    expect(readEditedText(make("Big\nnews "), "single").text).toBe("Big news");
  });

  it("maps a place on the page to the same place in the stored text", () => {
    const element = make("<p>Alpha beta.</p><p>Gamma delta.</p>");
    const read = readEditedText(element, "paragraphs");
    const second = element.querySelectorAll("p")[1]!.firstChild!;
    // "Gamma" starts after "Alpha beta." and the blank line.
    expect(read.offsetOf(second, 0)).toBe("Alpha beta.\n\n".length);
    expect(
      read.text.slice(read.offsetOf(second, 0), read.offsetOf(second, 5)),
    ).toBe("Gamma");
    const first = element.querySelector("p")!.firstChild!;
    expect(read.offsetOf(first, 6)).toBe(6);
    // The end of the element is the end of the text.
    expect(read.offsetOf(element, element.childNodes.length)).toBe(
      read.text.length,
    );
  });
});
