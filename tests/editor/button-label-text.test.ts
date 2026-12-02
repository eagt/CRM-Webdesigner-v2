import { describe, expect, it } from "vitest";
import { UI } from "@/editor/strings";

// Buttons read in Title Case (CLAUDE.md, "Coding rules"), also where a word
// of the label comes from data: a section name, a field name, a kind of file.

describe("editor button labels built from names", () => {
  it("title-cases the name inside Add and Remove", () => {
    expect(UI.addName("Top banner")).toBe("Add Top Banner");
    expect(UI.form.add("team member")).toBe("Add Team Member");
    expect(UI.form.addAnother("team member")).toBe("Add Another Team Member");
    expect(UI.form.remove("opening hours")).toBe("Remove Opening Hours");
  });

  it("title-cases the kind of file and the area of the site", () => {
    expect(UI.media.choose("an image or video")).toBe(
      "Choose an Image or Video",
    );
    expect(UI.media.replace("a video")).toBe("Replace a Video");
    expect(UI.nav.add("header")).toBe("Add Link to Header");
  });

  it("title-cases the colour name in a suggestion, not the colour", () => {
    expect(UI.tokens.useSuggestion("Primary colour", "#1a2b3c")).toBe(
      "Set Primary Colour to #1a2b3c",
    );
  });

  it("writes the fixed labels in Title Case", () => {
    expect(UI.history.showChanges(3)).toBe("Show Changes in Version 3");
    expect(UI.history.restore(3)).toBe("Restore Version 3");
    expect(UI.history.confirmYes(3)).toBe("Yes, Restore Version 3");
    expect(UI.newer.load(4)).toBe("Load Version 4");
    expect(UI.newer.loadKeep(4)).toBe(
      "Load Version 4 and Keep My Changes as a Draft",
    );
    expect(UI.newer.combine(4)).toBe("Combine My Changes with Version 4");
  });
});
