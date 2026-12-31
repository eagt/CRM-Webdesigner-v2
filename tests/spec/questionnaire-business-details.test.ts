import { describe, expect, it } from "vitest";
import { businessStepSchema, questionnaireAnswersSchema } from "@/spec";
import { bakery } from "../ai/helpers";

const business = () => bakery().business;
describe("optional business details", () => {
  it("accepts address, hours, social links and a current website", () => {
    const details = {
      address: "1 High Street, York",
      hours: "Mon–Fri: 9–5",
      facebook: "https://facebook.com/example",
      instagram: "https://instagram.com/example",
      currentWebsite: "https://example.com",
      otherSocialLabel: "Mastodon",
      otherSocialLink: "https://social.example/@shop",
    };
    expect(
      businessStepSchema.parse({ ...business(), ...details }),
    ).toMatchObject(details);
  });
  it.each(["facebook", "instagram", "currentWebsite", "otherSocialLink"])(
    "rejects unsafe %s links",
    (key) => {
      for (const link of [
        "http://example.com",
        "javascript:alert(1)",
        "https://u:p@example.com",
        `https://example.com/${"x".repeat(2100)}`,
      ]) {
        expect(
          businessStepSchema.safeParse({ ...business(), [key]: link }).success,
        ).toBe(false);
      }
    },
  );
  it.each(["address", "hours"])(
    "enforces the %s limit and rejects blank text",
    (key) => {
      expect(
        businessStepSchema.safeParse({ ...business(), [key]: "a".repeat(500) })
          .success,
      ).toBe(true);
      expect(
        businessStepSchema.safeParse({ ...business(), [key]: "a".repeat(501) })
          .success,
      ).toBe(false);
      expect(
        businessStepSchema.safeParse({ ...business(), [key]: "  " }).success,
      ).toBe(false);
    },
  );
  it("still reads old answers", () => {
    expect(questionnaireAnswersSchema.parse(bakery()).answersVersion).toBe(1);
  });
});
