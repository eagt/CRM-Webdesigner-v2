import { describe, expect, it } from "vitest";
import {
  findEditableText,
  setAtPath,
  stringLeaves,
} from "@/editor/inline-edit";

// Typing straight on the preview: a clicked element is matched to the string
// of the section's content it shows, so the edit goes to the right field.

const content = {
  heading: "Welcome",
  body: "Same",
  cta: { label: "Go", href: "/x" },
  items: [{ title: "Same" }, { title: "Other" }],
};

describe("stringLeaves", () => {
  it("lists every text of the content with its path, in order", () => {
    expect(stringLeaves(content).map((l) => l.path.join("."))).toEqual([
      "heading",
      "body",
      "cta.label",
      "cta.href",
      "items.0.title",
      "items.1.title",
    ]);
  });
});

describe("setAtPath", () => {
  it("returns a copy with one text replaced", () => {
    const next = setAtPath(
      content,
      ["items", 1, "title"],
      "New",
    ) as typeof content;
    expect(next.items[1]!.title).toBe("New");
    expect(content.items[1]!.title).toBe("Other");
  });
});

describe("findEditableText", () => {
  const root = () => {
    const el = document.createElement("section");
    el.innerHTML =
      '<h2>Welcome</h2><p>Same</p><ul><li><p>Same</p></li><li><p> Other </p></li></ul><a href="/x"><span>Go</span></a>';
    return el;
  };

  it("finds the path of the element that was clicked", () => {
    const el = root();
    const hit = findEditableText(el, el.querySelector("h2")!, content);
    expect(hit?.path).toEqual(["heading"]);
  });

  it("tells two equal texts apart by their place", () => {
    const el = root();
    const second = el.querySelectorAll("p")[1]!;
    expect(findEditableText(el, second, content)?.path).toEqual([
      "items",
      0,
      "title",
    ]);
  });

  it("ignores whitespace around the text", () => {
    const el = root();
    const other = el.querySelectorAll("p")[2]!;
    expect(findEditableText(el, other, content)?.path).toEqual([
      "items",
      1,
      "title",
    ]);
  });

  it("does not edit a link or a button (they are set in the panel)", () => {
    const el = root();
    expect(findEditableText(el, el.querySelector("span")!, content)).toBeNull();
  });

  it("finds a link label when asked to (a double click)", () => {
    const el = root();
    const hit = findEditableText(el, el.querySelector("span")!, content, {
      links: true,
    });
    expect(hit?.path).toEqual(["cta", "label"]);
  });

  it("finds nothing for a text that is not in the content", () => {
    const el = document.createElement("section");
    el.innerHTML = "<p>Made by the renderer</p>";
    expect(findEditableText(el, el.querySelector("p")!, content)).toBeNull();
  });
});
