import { describe, expect, it } from "vitest";
import {
  applyContent,
  carryOverTeamWork,
  generatedContentSchema,
  planContent,
  promptAnswers,
} from "@/ai";
import { questionnaireAnswersSchema, starterSpec } from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery } from "./helpers";

const answers = (extra: Record<string, string>) =>
  questionnaireAnswersSchema.parse({
    ...bakery(),
    business: { ...bakery().business, ...extra },
  });
function written(extra: Record<string, string>) {
  const a = answers(extra);
  const plan = planContent(a);
  const recorded = loadClaudeFixture("site-content-bakery").response
    .toolUses?.[0]?.input as Record<string, unknown>;
  const input = Object.fromEntries(
    ["seo", ...plan.slots].map((slot) => [slot, recorded[slot]]),
  );
  const content = generatedContentSchema(plan, a).parse(input);
  return applyContent(
    starterSpec(a, {
      siteId: "pending",
      now: "2026-12-31T10:00:00.000Z",
      updatedBy: "user_1",
    }),
    a,
    { plan, content },
  ).spec;
}
const details = {
  address: "1 High Street, York",
  hours: "Mon–Fri: 9–5",
  facebook: "https://facebook.com/example",
  instagram: "https://instagram.com/example",
  currentWebsite: "https://example.com",
  otherSocialLabel: "Mastodon",
  otherSocialLink: "https://social.example/@shop",
};
describe("business details in a site", () => {
  it("places supplied contact details and social links, without sending links to the AI", () => {
    const spec = written(details);
    const contact = spec.pages
      .flatMap((p) => p.sections)
      .find((s) => s.type === "contact");
    expect(contact?.content).toMatchObject({
      address: details.address,
      hours: [{ days: "Mon–Fri", time: "9–5" }],
    });
    expect(spec.navigation.footer).toEqual(
      expect.arrayContaining([
        {
          label: "Facebook",
          target: { kind: "external", url: details.facebook },
        },
        {
          label: "Instagram",
          target: { kind: "external", url: details.instagram },
        },
      ]),
    );
    expect(spec.navigation.footer).toContainEqual({
      label: "Mastodon",
      target: { kind: "external", url: details.otherSocialLink },
    });
    expect(
      spec.navigation.footer.some(
        (link) =>
          link.target.kind === "external" &&
          link.target.url === details.currentWebsite,
      ),
    ).toBe(false);
    expect(JSON.stringify(promptAnswers(answers(details)))).not.toContain(
      "https://",
    );
  });
  it("keeps a time-only hours line intact", () => {
    const spec = written({ hours: "9:00–17:00" });
    const contact = spec.pages
      .flatMap((page) => page.sections)
      .find((section) => section.type === "contact");
    expect(contact?.content).toMatchObject({
      hours: [{ days: "Hours", time: "9:00–17:00" }],
    });
  });
  it("does not plan a contact section for opening hours alone", () => {
    const base = bakery();
    const a = questionnaireAnswersSchema.parse({
      ...base,
      business: {
        name: base.business.name,
        description: base.business.description,
        language: "en",
        hours: "By appointment",
      },
    });
    expect(planContent(a).slots).not.toContain("contact");
  });
  it("falls back to town and applies removed details on rewrite", () => {
    const old = written(details);
    const fresh = written({});
    const rewritten = carryOverTeamWork(old, fresh).spec;
    const contact = rewritten.pages
      .flatMap((p) => p.sections)
      .find((s) => s.type === "contact");
    expect(contact?.content).toMatchObject({
      address: bakery().business.location,
    });
    expect(contact?.content).not.toHaveProperty("hours");
    expect(
      rewritten.navigation.footer.some(
        (link) =>
          link.target.kind === "external" &&
          link.target.url === details.facebook,
      ),
    ).toBe(false);
  });
});
