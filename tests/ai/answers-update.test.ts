import { describe, expect, it } from "vitest";
import {
  applyContent,
  applySectionContent,
  baselineSource,
  carryOverTeamWork,
  generatedContentSchema,
  planContent,
  updateFooterLinks,
  updateSectionFromAnswers,
  type GeneratedContent,
} from "@/ai";
import {
  siteSpecSchema,
  starterSpec,
  type QuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited } from "./helpers";

/**
 * A changed answer reaches ONE part of a stored site without a whole-site
 * rewrite: the contact section, a main button, the footer links. Code puts the
 * values in; the AI never sees them. What the team changed by hand is kept.
 * `source.written` records what code last wrote, and tells the two apart.
 */

const NOW = "2026-12-31T10:00:00.000Z";
const BOOK = "https://book.example/visit";
const BOOK2 = "https://book.example/new-place";
const FB = "https://facebook.com/example";
const FB2 = "https://facebook.com/new-page";
const IG = "https://instagram.com/example";
const WHOLE = ["home", "about", "services", "contact"] as const;

const withDetails = (
  business: Partial<QuestionnaireAnswers["business"]>,
  audience: Partial<QuestionnaireAnswers["audience"]> = {},
  pages: QuestionnaireAnswers["pages"]["wanted"] = [...WHOLE],
) =>
  edited(bakery(), (a) => {
    a.business = { ...a.business, ...business };
    a.audience = { ...a.audience, ...audience };
    a.pages.wanted = pages;
  });

/** A site as a whole-site write makes it: text from the recording, details from code. */
function written(answers: QuestionnaireAnswers): SiteSpec {
  const plan = planContent(answers);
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

/** The same site after Edit Answers: only the answers differ. */
const withAnswers = (
  spec: SiteSpec,
  answers: QuestionnaireAnswers,
): SiteSpec =>
  spec.source.origin === "questionnaire"
    ? {
        ...spec,
        source: { ...spec.source, questionnaireAnswers: answers },
      }
    : spec;

const sections = (spec: SiteSpec, type: Section["type"]) =>
  spec.pages.flatMap((p) => p.sections).filter((s) => s.type === type);
const one = (spec: SiteSpec, type: Section["type"]): Section => {
  const found = sections(spec, type)[0];
  if (!found) throw new Error(`no ${type} section`);
  return found;
};
const button = (section: Section) =>
  "primaryButton" in section.content
    ? section.content.primaryButton
    : undefined;
const writtenOf = (spec: SiteSpec) =>
  spec.source.origin === "questionnaire" ? spec.source.written : undefined;

/** Replace one section in a spec (what the server step does). */
const put = (spec: SiteSpec, next: Section, source?: SiteSpec["source"]) =>
  siteSpecSchema.parse({
    ...spec,
    ...(source ? { source } : {}),
    pages: spec.pages.map((page) => ({
      ...page,
      sections: page.sections.map((s) => (s.id === next.id ? next : s)),
    })),
  });

/** What the server step does for one section after the AI wrote its text. */
function rewriteOne(spec: SiteSpec, id: string, answers: QuestionnaireAnswers) {
  const stored = withAnswers(spec, answers);
  const section = stored.pages
    .flatMap((p) => p.sections)
    .find((s) => s.id === id)!;
  const fake = loadClaudeFixture("site-content-bakery").response.toolUses?.[0]
    ?.input as Record<string, Record<string, unknown>>;
  const content = {
    hero: { ...fake.hero },
    about: fake.about,
    services: fake.services,
    faq: fake.faq,
    cta: fake.cta,
    contact: fake.contact,
  } as unknown as GeneratedContent;
  const text = applySectionContent(section, content);
  const out = updateSectionFromAnswers(stored, text, answers);
  return { ...out, spec: put(stored, out.section, out.source) };
}

describe("contact details reach the contact section", () => {
  it("puts a changed address, phone and email in, and nothing else moves", () => {
    const before = written(withDetails({ address: "1 High Street, York" }));
    const next = withDetails({
      address: "9 Low Road, Leeds",
      phone: "+44 113 000 1111",
      email: "new@fennelandflour.example",
    });
    const id = one(before, "contact").id;
    const { spec, kept } = rewriteOne(before, id, next);
    expect(one(spec, "contact").content).toMatchObject({
      address: "9 Low Road, Leeds",
      phone: "+44 113 000 1111",
      email: "new@fennelandflour.example",
    });
    expect(kept).toEqual([]);
    // Nothing outside the contact section and the record changed.
    for (const type of [
      "hero",
      "about",
      "services",
      "faq",
      "footer",
    ] as const) {
      expect(one(spec, type)).toEqual(one(before, type));
    }
    expect(writtenOf(spec)?.contact?.address).toBe("9 Low Road, Leeds");
  });

  it("adds hours, changes them, and removes them", () => {
    const base = written(withDetails({}));
    const id = one(base, "contact").id;
    const added = rewriteOne(base, id, withDetails({ hours: "Mon–Fri: 9–5" }));
    expect(one(added.spec, "contact").content).toMatchObject({
      hours: [{ days: "Mon–Fri", time: "9–5" }],
    });
    const changed = rewriteOne(
      added.spec,
      id,
      withDetails({ hours: "Mon–Sat: 8–6" }),
    );
    expect(one(changed.spec, "contact").content).toMatchObject({
      hours: [{ days: "Mon–Sat", time: "8–6" }],
    });
    const removed = rewriteOne(changed.spec, id, withDetails({}));
    expect(
      "hours" in one(removed.spec, "contact").content &&
        (one(removed.spec, "contact").content as { hours?: unknown }).hours,
    ).toBeFalsy();
  });

  it("falls back to the town when the full address is removed", () => {
    const before = written(withDetails({ address: "1 High Street, York" }));
    const { spec } = rewriteOne(
      before,
      one(before, "contact").id,
      withDetails({}),
    );
    expect(one(spec, "contact").content).toMatchObject({ address: "Bristol" });
  });

  it("keeps a value the team set by hand, and says so; the rest still follows", () => {
    const before = written(withDetails({ address: "1 High Street, York" }));
    const contact = one(before, "contact");
    const handSet = put(before, {
      ...contact,
      content: { ...contact.content, address: "Unit 4, The Old Mill" },
    } as Section);
    const { spec, kept } = rewriteOne(
      handSet,
      contact.id,
      withDetails({
        address: "9 Low Road, Leeds",
        phone: "+44 113 000 1111",
      }),
    );
    expect(one(spec, "contact").content).toMatchObject({
      address: "Unit 4, The Old Mill",
      phone: "+44 113 000 1111",
    });
    expect(kept).toEqual(["address"]);
  });

  it("treats a site with no record as the team's own, so nothing is overwritten", () => {
    const before = written(withDetails({ address: "1 High Street, York" }));
    if (before.source.origin !== "questionnaire") throw new Error("source");
    const { written: _w, ...plain } = before.source;
    void _w;
    const old: SiteSpec = { ...before, source: plain };
    const { spec, kept } = rewriteOne(
      old,
      one(old, "contact").id,
      withDetails({ address: "9 Low Road, Leeds" }),
    );
    expect(one(spec, "contact").content).toMatchObject({
      address: "1 High Street, York",
    });
    expect(kept).toEqual(["address"]);
  });

  it("leaves about, services and faq alone", () => {
    const before = written(withDetails({}));
    const next = withDetails(
      { address: "9 Low Road, Leeds" },
      { bookingLink: BOOK },
    );
    for (const type of ["about", "services", "faq"] as const) {
      const section = one(before, type);
      const out = updateSectionFromAnswers(
        withAnswers(before, next),
        section,
        next,
      );
      expect(out.section).toBe(section);
      expect(out.kept).toEqual([]);
    }
  });
});

describe("a baseline is taken from the answers a site was written from", () => {
  it("records what the previous answers wrote, only when there is no record", () => {
    const prev = withDetails({
      address: "1 High Street, York",
      facebook: FB,
    });
    const before = written(prev);
    if (before.source.origin !== "questionnaire") throw new Error("source");
    const { written: _w, ...plain } = before.source;
    void _w;
    const baseline = baselineSource(plain, prev);
    expect(baseline).toMatchObject({
      written: {
        contact: { address: "1 High Street, York" },
        social: [{ slot: "facebook", label: "Facebook", url: FB }],
      },
    });
    // A record that is there is never replaced.
    expect(baselineSource(baseline, withDetails({}))).toEqual(baseline);
  });

  it("lets an old site follow a changed answer once the baseline was taken", () => {
    const prev = withDetails({ address: "1 High Street, York" });
    const before = written(prev);
    if (before.source.origin !== "questionnaire") throw new Error("source");
    const { written: _w, ...plain } = before.source;
    void _w;
    const next = withDetails({ address: "9 Low Road, Leeds" });
    const old = withAnswers(
      { ...before, source: baselineSource(plain, prev) },
      next,
    );
    const { spec, kept } = rewriteOne(old, one(old, "contact").id, next);
    expect(one(spec, "contact").content).toMatchObject({
      address: "9 Low Road, Leeds",
    });
    expect(kept).toEqual([]);
  });
});

describe("the main button follows the booking or shop link", () => {
  const book = (link?: string) =>
    withDetails(
      {},
      { goals: ["book"], ...(link ? { bookingLink: link } : {}) },
    );

  it("a link added reaches the hero, and only the hero until the call to action is updated", () => {
    const before = written(book());
    const hero = one(before, "hero");
    const cta = one(before, "cta");
    const a = rewriteOne(before, hero.id, book(BOOK));
    expect(button(one(a.spec, "hero"))?.target).toEqual({
      kind: "external",
      url: BOOK,
    });
    expect(button(one(a.spec, "cta"))).toEqual(button(cta));
    const b = rewriteOne(a.spec, cta.id, book(BOOK));
    expect(button(one(b.spec, "cta"))?.target).toEqual({
      kind: "external",
      url: BOOK,
    });
    expect(a.kept).toEqual([]);
  });

  it("a changed link follows on both buttons, one section at a time", () => {
    const before = written(book(BOOK));
    const hero = one(before, "hero");
    const cta = one(before, "cta");
    const a = rewriteOne(before, hero.id, book(BOOK2));
    expect(button(one(a.spec, "hero"))?.target).toEqual({
      kind: "external",
      url: BOOK2,
    });
    // The call to action still has the old link, and it is still the answers' own.
    expect(button(one(a.spec, "cta"))?.target).toEqual({
      kind: "external",
      url: BOOK,
    });
    expect(writtenOf(a.spec)?.buttonLinks).toEqual(
      expect.arrayContaining([BOOK, BOOK2]),
    );
    const b = rewriteOne(a.spec, cta.id, book(BOOK2));
    expect(button(one(b.spec, "cta"))?.target).toEqual({
      kind: "external",
      url: BOOK2,
    });
    // The old link is not on any button now, so it is forgotten.
    expect(writtenOf(b.spec)?.buttonLinks).toEqual([BOOK2]);
    expect(
      b.spec.source.origin === "questionnaire" && b.spec.source.buttonLink,
    ).toBe(BOOK2);
  });

  it("a removed link leads to the contact section again: its page from the call to action, its anchor on a one-page site", () => {
    const before = written(book(BOOK));
    const cta = one(before, "cta");
    const { spec } = rewriteOne(before, cta.id, book());
    expect(button(one(spec, "cta"))?.target).toEqual({
      kind: "page",
      pageId: "page_contact",
    });
    const single = written(
      withDetails({}, { goals: ["book"], bookingLink: BOOK }, ["home"]),
    );
    const hero = one(single, "hero");
    const back = rewriteOne(
      single,
      hero.id,
      withDetails({}, { goals: ["book"] }, ["home"]),
    );
    expect(button(one(back.spec, "hero"))?.target).toEqual({
      kind: "anchor",
      anchorId: "contact",
    });
  });

  it("a link of a goal that is no longer first is not used", () => {
    const before = written(book(BOOK));
    const next = withDetails(
      {},
      {
        goals: ["visit", "book"],
        bookingLink: BOOK,
      },
    );
    const { spec } = rewriteOne(before, one(before, "hero").id, next);
    expect(button(one(spec, "hero"))?.target.kind).not.toBe("external");
  });

  it("keeps a target the team set by hand, and says so", () => {
    const before = written(book(BOOK));
    const hero = one(before, "hero");
    const handSet = put(before, {
      ...hero,
      content: {
        ...hero.content,
        primaryButton: {
          ...button(hero)!,
          target: { kind: "external", url: "https://team.example/offer" },
        },
      },
    } as Section);
    const { spec, kept } = rewriteOne(handSet, hero.id, book(BOOK2));
    expect(button(one(spec, "hero"))?.target).toEqual({
      kind: "external",
      url: "https://team.example/offer",
    });
    expect(kept).toEqual(["button"]);
    // The call to action is a different place: it still follows.
    const cta = rewriteOne(handSet, one(handSet, "cta").id, book(BOOK2));
    expect(button(one(cta.spec, "cta"))?.target).toEqual({
      kind: "external",
      url: BOOK2,
    });
  });

  it("leaves a hero with no button alone", () => {
    const before = written(book());
    const hero = one(before, "hero");
    const noButton = put(before, {
      ...hero,
      content: { heading: "x", subheading: "y" },
    } as Section);
    const out = rewriteOne(noButton, hero.id, book(BOOK));
    expect(button(one(out.spec, "hero"))).toBeUndefined();
  });

  it("does nothing to a button when the site has no contact section", () => {
    const before = written(book());
    const noContact: SiteSpec = {
      ...before,
      pages: before.pages.map((p) => ({
        ...p,
        sections: p.sections.filter((s) => s.type !== "contact"),
      })),
    };
    const hero = one(noContact, "hero");
    const out = updateSectionFromAnswers(
      withAnswers(noContact, book(BOOK)),
      hero,
      book(BOOK),
    );
    expect(button(out.section)).toEqual(button(hero));
  });
});

describe("social links reach the footer", () => {
  const footerOf = (spec: SiteSpec) =>
    spec.navigation.footer.map((l) => [
      l.label,
      l.target.kind === "external" ? l.target.url : l.target.kind,
    ]);

  it("adds a link, changes its address and label in place, and removes it", () => {
    const before = written(withDetails({}));
    const added = updateFooterLinks(
      withAnswers(before, withDetails({ facebook: FB, instagram: IG })),
      withDetails({ facebook: FB, instagram: IG }),
    );
    expect(added.changed).toBe(true);
    expect(footerOf(added.spec)).toEqual(
      expect.arrayContaining([
        ["Facebook", FB],
        ["Instagram", IG],
      ]),
    );
    expect(siteSpecSchema.safeParse(added.spec).success).toBe(true);

    const next = withDetails({
      facebook: FB2,
      instagram: IG,
      otherSocialLabel: "Mastodon",
      otherSocialLink: "https://social.example/@shop",
    });
    const changed = updateFooterLinks(withAnswers(added.spec, next), next);
    const list = footerOf(changed.spec);
    expect(list).toContainEqual(["Facebook", FB2]);
    expect(list).not.toContainEqual(["Facebook", FB]);
    expect(list).toContainEqual(["Mastodon", "https://social.example/@shop"]);
    // Changed in place: the Facebook link keeps its place.
    expect(list.findIndex(([label]) => label === "Facebook")).toBe(
      footerOf(added.spec).findIndex(([label]) => label === "Facebook"),
    );

    const none = withDetails({ instagram: IG });
    const removed = updateFooterLinks(withAnswers(changed.spec, none), none);
    const left = footerOf(removed.spec);
    expect(left).toContainEqual(["Instagram", IG]);
    expect(left.map(([label]) => label)).not.toContain("Facebook");
    expect(left.map(([label]) => label)).not.toContain("Mastodon");
    expect(writtenOf(removed.spec)?.social).toEqual([
      { slot: "instagram", label: "Instagram", url: IG },
    ]);
  });

  it("never touches a footer link the team added, or one the team edited", () => {
    const before = written(withDetails({ facebook: FB }));
    const teamLink = {
      label: "Our Blog",
      target: { kind: "external" as const, url: "https://blog.example" },
    };
    const edited1 = {
      ...before,
      navigation: {
        ...before.navigation,
        footer: [
          ...before.navigation.footer.map((l) =>
            l.label === "Facebook"
              ? {
                  ...l,
                  target: {
                    kind: "external" as const,
                    url: "https://team.example/fb",
                  },
                }
              : l,
          ),
          teamLink,
        ],
      },
    };
    const next = withDetails({ facebook: FB2 });
    const out = updateFooterLinks(withAnswers(edited1, next), next);
    expect(footerOf(out.spec)).toContainEqual([
      "Our Blog",
      "https://blog.example",
    ]);
    expect(footerOf(out.spec)).toContainEqual([
      "Facebook",
      "https://team.example/fb",
    ]);
    // No second Facebook link is added next to the team's.
    expect(footerOf(out.spec).filter(([l]) => l === "Facebook")).toHaveLength(
      1,
    );
    expect(out.kept).toEqual(["Facebook"]);
  });

  it("does not add a link the footer already has", () => {
    const before = written(withDetails({}));
    const teamFb = {
      label: "Our Facebook",
      target: { kind: "external" as const, url: FB },
    };
    const site = {
      ...before,
      navigation: {
        ...before.navigation,
        footer: [...before.navigation.footer, teamFb],
      },
    };
    const next = withDetails({ facebook: FB });
    const out = updateFooterLinks(withAnswers(site, next), next);
    expect(footerOf(out.spec).filter(([, url]) => url === FB)).toHaveLength(1);
  });

  it("reports no change when the footer already matches, and leaves the spec as it was", () => {
    const answers = withDetails({ facebook: FB });
    const before = written(answers);
    const out = updateFooterLinks(before, answers);
    expect(out.changed).toBe(false);
    expect(out.spec).toEqual(before);
  });

  it("changes only the navigation and the record", () => {
    const before = written(withDetails({}));
    const next = withDetails({ facebook: FB });
    const out = updateFooterLinks(withAnswers(before, next), next);
    expect({ ...out.spec, navigation: null, source: null }).toEqual({
      ...before,
      navigation: null,
      source: null,
    });
  });
});

describe("a whole-site rewrite after separate updates", () => {
  const book = (link: string) =>
    withDetails({}, { goals: ["book"], bookingLink: link });

  it("still treats the link left on the other button as the answers' own, and records what it wrote", () => {
    const first = written(book(BOOK));
    // Only the hero was written again with the new link: the call to action has the old one.
    const mid = rewriteOne(first, one(first, "hero").id, book(BOOK2)).spec;
    const answers = book("https://book.example/third");
    const fresh = written(answers);
    const { spec } = carryOverTeamWork(withAnswers(mid, answers), fresh);
    for (const type of ["hero", "cta"] as const) {
      expect(button(one(spec, type))?.target).toEqual({
        kind: "external",
        url: "https://book.example/third",
      });
    }
    expect(writtenOf(spec)?.buttonLinks).toEqual([
      "https://book.example/third",
    ]);
    expect(writtenOf(spec)?.contact?.email).toBe(answers.business.email);
  });

  it("records the social links it wrote, so the footer can follow them later", () => {
    const answers = withDetails({ facebook: FB });
    const { spec } = carryOverTeamWork(
      written(withDetails({})),
      written(answers),
    );
    expect(writtenOf(spec)?.social).toEqual([
      { slot: "facebook", label: "Facebook", url: FB },
    ]);
  });
});
