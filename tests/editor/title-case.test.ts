import { describe, expect, it } from "vitest";
import { titleCaseFix, toTitleCase } from "@/editor/title-case";

describe("titleCaseFix", () => {
  it.each([
    "New Site",
    "Sign Out",
    "Back to Companies",
    "Save Access to Bakery",
    "Go Back and Change an Answer",
    "Request Changes",
    "Saving…",
    "×",
    "Version 3",
    "Sign In",
    "Load Version Name and Keep My Changes as a Draft",
    "Signing In…",
    "Turn On Growing Headings",
    "Show on the Page",
    "Use the Server's Own Claude Key Again",
  ])("accepts %s", (label) => {
    expect(titleCaseFix(label)).toBeNull();
  });

  it.each([
    ["New site", "New Site"],
    ["Sign out", "Sign Out"],
    ["Back To Companies", "Back to Companies"],
    ["save role", "Save Role"],
    ["Go back and change an answer", "Go Back and Change an Answer"],
    ["Of course", "Of Course"],
    ["Sign in", "Sign In"],
    ["Signing in…", "Signing In…"],
    ["Turn on growing headings", "Turn On Growing Headings"],
    ["Show on the page", "Show on the Page"],
  ])("fixes %s", (label, fixed) => {
    expect(titleCaseFix(label)).toBe(fixed);
  });
});

describe("toTitleCase inside a longer label", () => {
  it("keeps a leading connecting word lowercase when it is not the start", () => {
    expect(toTitleCase("an image or video", false)).toBe("an Image or Video");
    expect(toTitleCase("an image or video")).toBe("An Image or Video");
  });
});
