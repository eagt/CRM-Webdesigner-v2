import { describe, expect, it } from "vitest";
import {
  MAX_QUOTE_LENGTH,
  linkAction,
  normaliseQuote,
} from "@/crm/portal/review-modes";

// X.25 Part B: the rules the two review modes apply, as plain functions.

describe("linkAction (Check Functionality)", () => {
  it("a link to another page of the preview goes to that page", () => {
    expect(linkAction("/preview/about")).toEqual({
      kind: "page",
      slug: "about",
    });
    expect(linkAction("/preview")).toEqual({ kind: "page", slug: "" });
  });

  it("a link to a section on the same page stays on the page (the browser moves there)", () => {
    expect(linkAction("#services")).toEqual({ kind: "anchor" });
  });

  it("a link to another website opens in a new tab", () => {
    expect(linkAction("https://example.com/x")).toEqual({
      kind: "external",
      href: "https://example.com/x",
    });
    expect(linkAction("http://example.org")).toEqual({
      kind: "external",
      href: "http://example.org/",
    });
  });

  it("anything else does nothing, and so does a link without an address", () => {
    expect(linkAction("javascript:alert(1)")).toEqual({ kind: "none" });
    expect(linkAction("/contact")).toEqual({ kind: "none" });
    expect(linkAction(null)).toEqual({ kind: "none" });
  });
});

describe("normaliseQuote (Mark Up)", () => {
  it("collapses the whitespace of the words and trims them", () => {
    expect(normaliseQuote("  make \n this\t  bigger ")).toEqual({
      ok: true,
      text: "make this bigger",
    });
  });

  it("refuses words that are empty once trimmed", () => {
    expect(normaliseQuote(" \n\t ")).toEqual({ ok: false, reason: "empty" });
  });

  it("accepts up to the limit and refuses more", () => {
    expect(normaliseQuote("x".repeat(MAX_QUOTE_LENGTH))).toMatchObject({
      ok: true,
    });
    expect(normaliseQuote("x".repeat(MAX_QUOTE_LENGTH + 1))).toEqual({
      ok: false,
      reason: "long",
    });
  });
});
