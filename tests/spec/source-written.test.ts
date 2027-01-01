import { describe, expect, it } from "vitest";
import { siteSpecSchema } from "@/spec";
import { bakery } from "../ai/helpers";
import { validSpec } from "./helpers";

/** `source.written`: what code last put in the site from the answers (optional, additive). */

const withWritten = (written: unknown) => {
  const spec = validSpec() as Record<string, unknown>;
  return {
    ...spec,
    source: {
      origin: "questionnaire",
      questionnaireAnswers: bakery(),
      written,
    },
  };
};

describe("source.written", () => {
  it("is optional: a spec without it stays valid", () => {
    expect(siteSpecSchema.safeParse(withWritten(undefined)).success).toBe(true);
  });

  it("accepts contact details, social links and button links", () => {
    const result = siteSpecSchema.safeParse(
      withWritten({
        contact: {
          email: "a@b.example",
          address: "1 High Street",
          hours: [{ days: "Mon", time: "9" }],
        },
        social: [
          { slot: "facebook", label: "Facebook", url: "https://fb.example/x" },
        ],
        buttonLinks: ["https://book.example/a"],
      }),
    );
    expect(result.success).toBe(true);
  });

  it("refuses an unsafe address, an unknown slot and unknown keys", () => {
    for (const bad of [
      { buttonLinks: ["http://book.example"] },
      { buttonLinks: ["https://user:pw@book.example"] },
      { social: [{ slot: "tiktok", label: "T", url: "https://t.example" }] },
      {
        social: [{ slot: "facebook", label: "F", url: "javascript:alert(1)" }],
      },
      { extra: true },
    ]) {
      expect(siteSpecSchema.safeParse(withWritten(bad)).success).toBe(false);
    }
  });
});
