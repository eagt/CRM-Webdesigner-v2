import { describe, expect, it } from "vitest";
import { normaliseSourceUrl, readSourceUrl } from "@/spec";

// P7.7: the address a URL import starts from, kept in `source.sourceUrl` so
// the site can be imported again. What the person typed is tidied once, the
// same way every time, and never keeps a login or a fragment.

describe("normaliseSourceUrl", () => {
  it.each([
    ["https://example.com", "https://example.com/"],
    ["  https://example.com/about  ", "https://example.com/about"],
    ["http://example.com/", "http://example.com/"],
    ["HTTPS://Example.COM/Menu", "https://example.com/Menu"],
    ["example.com", "https://example.com/"],
    ["www.example.com/shop?page=2", "https://www.example.com/shop?page=2"],
    ["example.com:8080/a", "https://example.com:8080/a"],
    ["https://example.com/#top", "https://example.com/"],
    ["https://example.com/about#team", "https://example.com/about"],
  ])("%s → %s", (raw, expected) => {
    expect(normaliseSourceUrl(raw)).toBe(expected);
  });

  it.each([
    [""],
    ["   "],
    ["ftp://example.com/"],
    ["file:///etc/passwd"],
    ["javascript:alert(1)"],
    ["mailto:hello@example.com"],
    ["https://"],
    ["not a web address"],
    ["https://user:secret@example.com/"],
    ["https://user@example.com/"],
  ])("refuses %j", (raw) => {
    expect(normaliseSourceUrl(raw)).toBeNull();
  });

  it("is stable: tidying twice gives the same address", () => {
    const once = normaliseSourceUrl("Example.com/a b#x")!;
    expect(normaliseSourceUrl(once)).toBe(once);
  });
});

describe("readSourceUrl", () => {
  it("gives the address a URL site was imported from", () => {
    expect(
      readSourceUrl({ origin: "url", sourceUrl: "https://example.com/" }),
    ).toBe("https://example.com/");
  });

  it("gives null for a questionnaire site", () => {
    expect(
      readSourceUrl({ origin: "questionnaire", questionnaireAnswers: {} }),
    ).toBeNull();
  });
});
