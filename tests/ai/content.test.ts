import { describe, expect, it } from "vitest";
import {
  contactDetails,
  generatedContentSchema,
  planContent,
  TEXT_LIMITS,
} from "@/ai";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited, minimal } from "./helpers";

const input = (name: string) =>
  loadClaudeFixture(name).response.toolUses?.[0]?.input;

describe("planContent", () => {
  it("puts about, services and contact on their own pages when asked for, and the hero on home", () => {
    const plan = planContent(bakery());
    expect(plan.pages).toEqual([
      // P8.6a: the FAQ, and a CTA to the contact page, on home.
      { pageId: "page_home", slug: "", slots: ["hero", "faq", "cta"] },
      { pageId: "page_about", slug: "about", slots: ["about"] },
      { pageId: "page_services", slug: "services", slots: ["services"] },
      { pageId: "page_contact", slug: "contact", slots: ["contact"] },
    ]);
    expect(plan.slots).toEqual([
      "hero",
      "faq",
      "cta",
      "about",
      "services",
      "contact",
    ]);
    expect(plan.heroButton).toEqual({ kind: "page", pageId: "page_contact" });
    expect(plan.warnings).toEqual([]);
  });

  it("folds the pages that were not asked for into the home page (a one-page site)", () => {
    const plan = planContent(
      edited(bakery(), (a) => {
        a.pages.wanted = ["home"];
      }),
    );
    expect(plan.pages).toEqual([
      {
        pageId: "page_home",
        slug: "",
        // The template's order for the home page: services before about.
        // The FAQ before contact, and no CTA: contact follows (P8.6a).
        slots: ["hero", "services", "about", "faq", "contact"],
      },
    ]);
    expect(plan.heroButton).toEqual({ kind: "anchor" });
  });

  it("leaves contact out when there is nothing to show in it, and says so if a page was asked for", () => {
    const none = planContent(minimal());
    expect(none.slots).toEqual(["hero", "services", "about", "faq"]);
    expect(none.heroButton).toBeNull();
    expect(none.warnings).toEqual([]);

    const asked = planContent(
      edited(minimal(), (a) => {
        a.pages.wanted = ["home", "contact"];
      }),
    );
    expect(asked.pages.map((p) => p.slug)).toEqual([""]);
    expect(asked.warnings).toHaveLength(1);
    expect(asked.warnings[0]).toContain("contact page has no section");
  });

  it("each slot appears once, and every planned page is a page of the starter", () => {
    for (const wanted of [
      ["home"],
      ["home", "about"],
      ["home", "contact", "services"],
      ["home", "about", "services", "contact"],
    ] as const) {
      const plan = planContent(
        edited(bakery(), (a) => {
          a.pages.wanted = [...wanted];
        }),
      );
      expect(new Set(plan.slots).size).toBe(plan.slots.length);
      expect(plan.pages.map((p) => p.pageId)).toEqual(
        expect.arrayContaining(["page_home"]),
      );
    }
  });
});

describe("contactDetails", () => {
  it("takes email, phone and location from the answers, and nothing the AI wrote", () => {
    expect(contactDetails(bakery())).toEqual({
      email: "hello@fennelandflour.example",
      phone: "+44 117 496 0123",
      address: "Bristol",
    });
    expect(contactDetails(minimal())).toEqual({});
  });
});

describe("generatedContentSchema", () => {
  it("accepts the recorded answers for their plans", () => {
    for (const [name, answers] of [
      ["site-content-bakery", bakery()],
      ["site-content-minimal", minimal()],
    ] as const) {
      const schema = generatedContentSchema(planContent(answers), answers);
      expect(schema.safeParse(input(name)).success, name).toBe(true);
    }
  });

  it("asks only for the slots in the plan, and refuses any other key", () => {
    const answers = minimal();
    const schema = generatedContentSchema(planContent(answers), answers);
    expect(Object.keys(schema.shape)).toEqual([
      "seo",
      "hero",
      "services",
      "about",
      "faq",
    ]);
    const withContact = {
      ...(input("site-content-minimal") as object),
      contact: { heading: "x", intro: "y" },
    };
    expect(schema.safeParse(withContact).success).toBe(false);
  });

  it("asks for a hero button label only when the hero has somewhere to point", () => {
    const withButton = generatedContentSchema(planContent(bakery()), bakery());
    expect(Object.keys(withButton.shape.hero.shape)).toContain("buttonLabel");
    const without = generatedContentSchema(planContent(minimal()), minimal());
    expect(Object.keys(without.shape.hero.shape)).not.toContain("buttonLabel");
  });

  it("enforces the length limits exactly and rejects HTML, blank and untrimmed-blank text", () => {
    const answers = bakery();
    const schema = generatedContentSchema(planContent(answers), answers);
    // The tests edit arbitrary paths of the answer, so it is loose JSON here.
    type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- see above
    const base = () => structuredClone(input("site-content-bakery")) as Loose;
    const ok = (edit: (v: Loose) => void) => {
      const v = base();
      edit(v);
      return schema.safeParse(v).success;
    };
    expect(ok((v) => (v.hero.heading = "a".repeat(TEXT_LIMITS.heading)))).toBe(
      true,
    );
    expect(
      ok((v) => (v.hero.heading = "a".repeat(TEXT_LIMITS.heading + 1))),
    ).toBe(false);
    expect(
      ok(
        (v) => (v.seo.description = "a".repeat(TEXT_LIMITS.seoDescription + 1)),
      ),
    ).toBe(false);
    expect(
      ok((v) => (v.about.body = "a".repeat(TEXT_LIMITS.paragraph + 1))),
    ).toBe(false);
    expect(ok((v) => (v.hero.subheading = "   "))).toBe(false);
    expect(ok((v) => (v.about.body = "A <b>bold</b> claim"))).toBe(false);
    expect(ok((v) => (v.about.body = "<script>alert(1)</script>"))).toBe(false);
    // Angle brackets that are not a tag are plain text.
    expect(ok((v) => (v.about.body = "Open 9 < 5 > never"))).toBe(true);
  });

  it("needs exactly as many service items as the person gave", () => {
    const answers = bakery();
    const schema = generatedContentSchema(planContent(answers), answers);
    const value = structuredClone(input("site-content-bakery")) as {
      services: { items: unknown[] };
    };
    value.services.items.pop();
    const result = schema.safeParse(value);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(
      "exactly 3 service items",
    );
  });

  it("refuses the recorded invalid answer, at the three places it is wrong", () => {
    const answers = bakery();
    const schema = generatedContentSchema(planContent(answers), answers);
    const result = schema.safeParse(input("site-content-bakery-invalid"));
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual([
      "hero.heading",
      "about.body",
      "services.items",
    ]);
  });
});
