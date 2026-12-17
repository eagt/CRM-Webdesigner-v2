import { describe, expect, it } from "vitest";
import {
  applyContent,
  carryOverTeamWork,
  generatedContentSchema,
  planContent,
  planCarryOver,
  rewriteLayout,
  summarizeRewrite,
  summarizeRewriteOf,
} from "@/ai";
import { addSection } from "@/editor/transforms";
import {
  DEFAULT_TEMPLATE,
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type SiteSpec,
} from "@/spec";
import { describeRewrite } from "@/crm/generation/strings";
import { loadClaudeFixture } from "../mocks/claude";
import { deepFreeze } from "../spec/helpers";
import { bakery, edited } from "./helpers";

/**
 * P4.12: what a whole-site rewrite keeps of the team's work. No AI: the "new"
 * text comes from the recorded fixture, as in apply.test.ts.
 */

const NOW = "2026-11-26T10:00:00.000Z";

function written(answers: QuestionnaireAnswers): SiteSpec {
  const plan = planContent(answers);
  // The recorded answer, cut to what this plan asks for (a contact section is
  // not planned without details; the hero button only when there is one).
  const recorded = loadClaudeFixture("site-content-bakery").response
    .toolUses?.[0]?.input as Record<string, Record<string, unknown>>;
  const input: Record<string, unknown> = { seo: recorded.seo };
  for (const slot of plan.slots) input[slot] = { ...recorded[slot] };
  if (!plan.heroButton)
    delete (input.hero as Record<string, unknown>).buttonLabel;
  const content = generatedContentSchema(plan, answers).parse(input);
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: NOW,
    updatedBy: "user_1",
  });
  return applyContent(starter, answers, { content, plan }).spec;
}

const image = (id: string) => ({
  id,
  kind: "image" as const,
  url: `/media/${id}.jpg`,
  alt: id,
  width: 800,
  height: 600,
});

/** The stored site the team worked on: a picture, a hidden section, a hand-made section. */
function worked(answers = bakery()): SiteSpec {
  const spec = structuredClone(written(answers));
  spec.mediaLibrary = [image("img_1"), image("img_2")];
  const home = spec.pages.find((page) => page.slug === "")!;
  const hero = home.sections.find((s) => s.type === "hero")!;
  hero.media = ["img_1"];
  if (hero.type === "hero") hero.content.visual = "img_1";
  hero.variant = "split";
  hero.anchorId = "top";
  const about = spec.pages.find((page) => page.slug === "about")!.sections[0]!;
  about.visible = false;
  about.media = ["img_2"];
  return siteSpecSchema.parse(spec);
}

function withHandMade(spec: SiteSpec, pageSlug: string, after: string) {
  const page = spec.pages.find((p) => p.slug === pageSlug)!;
  const result = addSection(spec, page.id, "services", after);
  if (!result.ok) throw new Error(`could not add: ${result.reason}`);
  return result.spec;
}

const sectionsOf = (spec: SiteSpec, slug: string) =>
  spec.pages.find((page) => page.slug === slug)!.sections;

describe("carryOverTeamWork: sections the AI wrote", () => {
  it("keeps id, variant, media, visibility, anchor and the picture in the content; the text is new", () => {
    const stored = worked();
    const fresh = written(
      edited(bakery(), (a) => {
        a.business.name = "Rye & Co";
      }),
    );
    const { pages } = carryOverTeamWork(stored, fresh);
    const hero = pages.find((p) => p.slug === "")!.sections[0]!;
    expect(hero).toMatchObject({
      id: "sec_home_hero",
      variant: "split",
      media: ["img_1"],
      visible: true,
      anchorId: "top",
    });
    expect(hero.type === "hero" && hero.content.visual).toBe("img_1");
    expect(hero.type === "hero" && hero.content.heading).toBe(
      fresh.pages[0]!.sections[0]!.type === "hero"
        ? (fresh.pages[0]!.sections[0] as { content: { heading: string } })
            .content.heading
        : "",
    );
  });

  it("keeps a hidden section hidden, with its pictures", () => {
    const { pages } = carryOverTeamWork(worked(), written(bakery()));
    const about = sectionsOf({ pages } as SiteSpec, "about")[0]!;
    expect(about).toMatchObject({
      id: "sec_about_about",
      visible: false,
      media: ["img_2"],
    });
  });

  it("keeps a hero button's target and gives it the new label", () => {
    const stored = worked();
    const hero = sectionsOf(stored, "")[0]!;
    if (hero.type !== "hero") throw new Error("hero");
    hero.content.primaryButton = {
      label: "Old label",
      target: { kind: "page", pageId: "page_about" },
    };
    const fresh = written(bakery());
    const { pages } = carryOverTeamWork(stored, fresh);
    const kept = pages[0]!.sections[0]!;
    expect(kept.type === "hero" && kept.content.primaryButton?.target).toEqual({
      kind: "page",
      pageId: "page_about",
    });
    expect(kept.type === "hero" && kept.content.primaryButton?.label).not.toBe(
      "Old label",
    );
  });

  it("follows a slot that moved: about and services go onto home when their pages are no longer asked for", () => {
    const stored = worked();
    const answers = edited(bakery(), (a) => {
      a.pages.wanted = ["home", "contact"];
    });
    const result = carryOverTeamWork(stored, written(answers));
    const home = result.pages.find((p) => p.slug === "")!;
    const about = home.sections.find((s) => s.type === "about");
    // The stored id is kept, and so are the hiding and the picture.
    expect(about).toMatchObject({
      id: "sec_about_about",
      visible: false,
      media: ["img_2"],
    });
    expect(result.plan.pagesRemoved).toEqual(["About", "Services"]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  it("replaces a stored AI section whose slot is no longer planned, and reports it when it held work", () => {
    const answers = edited(bakery(), (a) => {
      a.pages.wanted = ["home"];
      delete a.business.email;
      delete a.business.phone;
      delete a.business.location;
    });
    const result = carryOverTeamWork(worked(), written(answers));
    const ids = result.pages.flatMap((p) => p.sections.map((s) => s.id));
    expect(ids).not.toContain("sec_contact_contact");
    // The about section moved onto home, so only the contact is gone.
    expect(ids).toContain("sec_about_about");
  });

  it("an id that no longer exists with nothing of its type to take its place is just replaced", () => {
    const stored = worked();
    stored.pages
      .find((p) => p.slug === "")!
      .sections.splice(0, 0, {
        ...structuredClone(sectionsOf(stored, "")[0]!),
        id: "sec_old_hero",
        visible: false,
      });
    // Two stored heroes, one planned: one takes the slot, the other is gone.
    const result = carryOverTeamWork(stored, written(bakery()));
    const heroes = result.pages
      .flatMap((p) => p.sections)
      .filter((s) => s.type === "hero");
    expect(heroes).toHaveLength(1);
    expect(result.plan.gone.map((g) => g.section.id)).toHaveLength(1);
  });
});

describe("carryOverTeamWork: sections added by hand", () => {
  it("keeps one whole, where it was: after the section it followed", () => {
    const stored = withHandMade(worked(), "", "sec_home_hero");
    const added = sectionsOf(stored, "")[1]!;
    const { pages } = carryOverTeamWork(stored, written(bakery()));
    const home = pages.find((p) => p.slug === "")!.sections;
    expect(home.map((s) => s.id)).toEqual([
      "sec_home_hero",
      added.id,
      "sec_home_faq",
      "sec_home_cta",
      "sec_home_footer",
    ]);
    expect(home[1]).toEqual(added);
  });

  it("never puts one after the footer", () => {
    const stored = withHandMade(worked(), "", "sec_home_footer");
    const { pages } = carryOverTeamWork(stored, written(bakery()));
    const home = pages.find((p) => p.slug === "")!.sections;
    expect(home.at(-1)!.type).toBe("footer");
  });

  it("moves one to the first page when its own page is gone, and says so", () => {
    const stored = withHandMade(worked(), "contact", "sec_contact_contact");
    const added = sectionsOf(stored, "contact")[1]!;
    const answers = edited(bakery(), (a) => {
      a.pages.wanted = ["home", "about"];
    });
    const result = carryOverTeamWork(stored, written(answers));
    const home = result.pages.find((p) => p.slug === "")!.sections;
    expect(home.some((s) => s.id === added.id)).toBe(true);
    const summary = summarizeRewrite(stored, rewriteLayout(answers));
    expect(summary.addedByHand).toEqual([
      { page: "Contact", section: "services", movedTo: "Home" },
    ]);
  });

  it("leaves one out, and reports it, when it links to a page the new site does not have", () => {
    const base = worked();
    const home = base.pages.find((p) => p.slug === "")!;
    const added = addSection(base, home.id, "hero", "sec_home_hero");
    if (!added.ok) throw new Error(added.reason);
    const stored = structuredClone(added.spec);
    const hand = stored.pages.find((p) => p.slug === "")!.sections[1]!;
    if (hand.type !== "hero") throw new Error("hero");
    hand.content.primaryButton = {
      label: "About",
      target: { kind: "page", pageId: "page_about" },
    };
    const valid = siteSpecSchema.parse(stored);
    const answers = edited(bakery(), (a) => {
      a.pages.wanted = ["home", "contact"];
    });
    const result = carryOverTeamWork(valid, written(answers));
    const ids = result.pages.flatMap((p) => p.sections.map((s) => s.id));
    expect(ids).not.toContain(hand.id);
    expect(result.lost.map((l) => l.section.id)).toEqual([hand.id]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    expect(
      describeRewrite(summarizeRewrite(valid, rewriteLayout(answers))).notKept,
    ).toEqual([
      "The top banner section your team added on the Home page links to a page the new site does not have",
    ]);
  });

  it("keeps a hand-made section's own pictures and hidden state", () => {
    const stored = withHandMade(worked(), "", "sec_home_hero");
    const added = sectionsOf(stored, "")[1]!;
    added.visible = false;
    added.media = ["img_2"];
    const { pages } = carryOverTeamWork(
      siteSpecSchema.parse(stored),
      written(bakery()),
    );
    expect(pages[0]!.sections[1]).toMatchObject({
      id: added.id,
      visible: false,
      media: ["img_2"],
    });
  });
});

describe("carryOverTeamWork: always a valid spec", () => {
  it("is valid for every combination of pages asked for, and leaves its inputs alone", () => {
    const options = [
      ["home"],
      ["home", "about"],
      ["home", "contact"],
      ["home", "about", "services", "contact"],
    ] as const;
    const stored = deepFreeze(
      withHandMade(worked(), "about", "sec_about_about"),
    );
    for (const wanted of options) {
      const answers = edited(bakery(), (a) => {
        a.pages.wanted = [...wanted];
      });
      const fresh = deepFreeze(written(answers));
      const { spec } = carryOverTeamWork(stored, fresh);
      expect(siteSpecSchema.safeParse(spec).success, wanted.join()).toBe(true);
    }
  });

  it("is the plain rewrite for a stored site with nothing to carry", () => {
    const fresh = written(bakery());
    const stored = written(bakery());
    const { pages, lost } = carryOverTeamWork(stored, fresh);
    expect(pages).toEqual(fresh.pages);
    expect(lost).toEqual([]);
  });

  it("carries a page's own search settings over to the page with the same id", () => {
    const stored = worked();
    stored.pages.find((p) => p.slug === "about")!.seo = {
      title: "About our ovens",
      ogImage: "img_1",
    };
    const { pages } = carryOverTeamWork(
      siteSpecSchema.parse(stored),
      written(bakery()),
    );
    expect(pages.find((p) => p.slug === "about")!.seo).toEqual({
      title: "About our ovens",
      ogImage: "img_1",
    });
  });
});

describe("planCarryOver and the 'what will be replaced' list", () => {
  it("names pages and sections from the stored spec and the plan, not a generic sentence", () => {
    const stored = withHandMade(worked(), "", "sec_home_hero");
    const answers = edited(bakery(), (a) => {
      a.pages.wanted = ["home", "contact"];
    });
    const summary = summarizeRewrite(stored, rewriteLayout(answers));
    const words = describeRewrite(summary);
    expect(words.replaced).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          // P8.6a: the FAQ and the CTA are written by the AI too.
          /^The text of the top banner, questions, call to action and footer on the Home page/,
        ),
        "The About page, which the answers no longer ask for",
      ]),
    );
    expect(words.kept).toEqual(
      expect.arrayContaining([
        "The 1 picture in the top banner section on the Home page",
        "The about section on the About page stays hidden",
        "The services section your team added on the Home page",
      ]),
    );
    expect(words.notKept).toEqual([]);
  });

  it("says what cannot be kept: a hidden section with no place in the new site", () => {
    const stored = worked();
    stored.pages.find((p) => p.slug === "contact")!.sections[0]!.visible =
      false;
    const answers = edited(bakery(), (a) => {
      delete a.business.email;
      delete a.business.phone;
      delete a.business.location;
      a.pages.wanted = ["home", "about", "services"];
    });
    const words = describeRewrite(
      summarizeRewrite(stored, rewriteLayout(answers)),
    );
    expect(words.notKept).toEqual([
      "The contact section on the Contact page: the new site has no place for it",
    ]);
  });

  it("the layout it plans is the layout the rewrite makes", () => {
    for (const wanted of [
      ["home"],
      ["home", "about", "services", "contact"],
    ] as const) {
      const answers = edited(bakery(), (a) => {
        a.pages.wanted = [...wanted];
      });
      const made = written(answers).pages.map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        sections: p.sections.map((s) => ({ id: s.id, type: s.type })),
      }));
      expect(rewriteLayout(answers, DEFAULT_TEMPLATE)).toEqual(made);
    }
  });

  it("gives nothing for a site with no answers, and leaves the stored spec alone", () => {
    const stored = deepFreeze(worked());
    const url = {
      ...stored,
      source: { type: "url", url: "https://x.example" },
    };
    expect(summarizeRewriteOf(url as unknown as SiteSpec)).toBeNull();
    expect(summarizeRewriteOf(stored)).not.toBeNull();
    // Hero, FAQ, CTA (P8.6a), about, services, contact and a footer per page.
    expect(planCarryOver(stored, rewriteLayout(bakery())).matched.length).toBe(
      10,
    );
  });
});

describe("carryOverTeamWork: the FAQ and the CTA (bug found in P8.6b)", () => {
  // Before the fix, a type `mergeSection` did not list took the fresh
  // section whole: a hidden FAQ came back, a changed layout, style or the
  // CTA's picture and second button were lost.
  function team(): SiteSpec {
    const spec = structuredClone(written(bakery()));
    spec.mediaLibrary = [image("img_1")];
    const home = spec.pages.find((page) => page.slug === "")!;
    const faq = home.sections.find((s) => s.type === "faq")!;
    faq.visible = false;
    faq.variant = "list";
    faq.style = { headingSize: "xl" };
    if (faq.type === "faq") faq.content.intro = "Added by the team.";
    const cta = home.sections.find((s) => s.type === "cta")!;
    cta.media = ["img_1"];
    if (cta.type === "cta") {
      cta.content.visual = "img_1";
      cta.content.secondaryButton = {
        label: "Our menu",
        target: { kind: "page", pageId: "page_services" },
      };
    }
    cta.variant = "card";
    return siteSpecSchema.parse(spec);
  }
  const fresh = () =>
    written(
      edited(bakery(), (a) => {
        a.business.name = "Fennel & Flour, Reborn";
      }),
    );

  it("keeps the FAQ hidden, in its layout and style, with the team's intro; the questions are new", () => {
    const { spec } = carryOverTeamWork(team(), fresh());
    const faq = sectionsOf(spec, "").find((s) => s.type === "faq")!;
    expect(faq).toMatchObject({
      id: "sec_home_faq",
      visible: false,
      variant: "list",
      style: { headingSize: "xl" },
    });
    expect(faq.type === "faq" && faq.content.intro).toBe("Added by the team.");
    expect(faq.type === "faq" && faq.content.items.length).toBeGreaterThan(0);
  });

  it("keeps the CTA's picture, second button and layout, and its button's target; the label is new", () => {
    const { spec } = carryOverTeamWork(team(), fresh());
    const cta = sectionsOf(spec, "").find((s) => s.type === "cta")!;
    expect(cta.variant).toBe("card");
    expect(cta.media).toEqual(["img_1"]);
    if (cta.type !== "cta") throw new Error("not a CTA");
    expect(cta.content.visual).toBe("img_1");
    expect(cta.content.secondaryButton?.label).toBe("Our menu");
    expect(cta.content.primaryButton).toEqual({
      label: "Get in touch",
      target: { kind: "page", pageId: "page_contact" },
    });
  });
});

describe("a page added by hand (X.13)", () => {
  const base = written(bakery());
  const stored = siteSpecSchema.parse({
    ...base,
    pages: [
      ...base.pages,
      {
        id: "page_added_privacy",
        slug: "privacy",
        title: "Privacy Notice",
        sections: [
          {
            id: "sec_added_privacy_text",
            type: "custom",
            variant: "default",
            visible: true,
            media: [],
            content: {
              blocks: [{ kind: "text", body: "The client's own words." }],
            },
          },
        ],
      },
    ],
    navigation: {
      ...base.navigation,
      footer: [
        {
          label: "Privacy Notice",
          target: { kind: "page", pageId: "page_added_privacy" },
        },
      ],
    },
  });
  const page = stored.pages.at(-1)!;

  it("is kept whole by a rewrite, with its menu link, without being named", () => {
    const out = carryOverTeamWork(deepFreeze(stored), written(bakery()));
    expect(out.spec.pages.at(-1)).toEqual(page);
    expect(out.spec.navigation.footer).toContainEqual(
      stored.navigation.footer[0],
    );
    expect(out.lost).toEqual([]);
  });

  it("is not listed as removed, and its text not as replaced or moved", () => {
    const summary = summarizeRewrite(stored, rewriteLayout(bakery()));
    expect(summary.pagesRemoved).not.toContain("Privacy Notice");
    expect(summary.addedByHand.map((s) => s.page)).not.toContain(
      "Privacy Notice",
    );
  });
});
