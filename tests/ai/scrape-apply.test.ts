import { describe, expect, it } from "vitest";
import {
  applyScrapedContent,
  planScrapedSite,
  scrapedContentSchema,
  ScrapeMappingError,
  type ScrapedContent,
} from "@/ai";
import {
  DEFAULT_TEMPLATE,
  siteSpecSchema,
  templateTokens,
  type SiteTemplate,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakerySite, body, ORIGIN, siteOf } from "./scrape-helpers";

// P7.3: the AI's text placed in a new spec. Ids, types, variants, order, links
// and contact details come from code and the source, never from the model.

const options = {
  sourceUrl: `${ORIGIN}/`,
  siteId: "pending",
  now: "2026-12-03T10:00:00.000Z",
  updatedBy: "user_1",
};

// P7.7: the address is kept for importing the site again, tidied the way
// `normaliseSourceUrl` tidies it, and never with a login.
describe("applyScrapedContent: source.sourceUrl", () => {
  it("stores the address tidied: scheme added, no fragment", () => {
    const { spec } = applyScrapedContent(bakery(), {
      ...options,
      sourceUrl: " fennel.example/#top ",
    });
    expect(spec.source).toEqual({
      origin: "url",
      sourceUrl: "https://fennel.example/",
    });
    expect(siteSpecSchema.parse(spec)).toEqual(spec);
  });

  it.each(["https://user:secret@fennel.example/", "ftp://fennel.example/", ""])(
    "refuses %j with ScrapeMappingError invalid_url",
    (sourceUrl) => {
      expect(() =>
        applyScrapedContent(bakery(), { ...options, sourceUrl }),
      ).toThrow(
        expect.objectContaining({
          name: "ScrapeMappingError",
          code: "invalid_url",
        }) as unknown as ScrapeMappingError,
      );
    },
  );
});

function bakery() {
  const plan = planScrapedSite(bakerySite());
  const content = scrapedContentSchema(plan).parse(
    loadClaudeFixture("scrape-mapping-bakery").response.toolUses![0]!.input,
  ) as ScrapedContent;
  return { plan, content };
}

describe("applyScrapedContent", () => {
  it("builds a valid spec from the URL: source, name, language, SEO, template tokens, no media", () => {
    const { spec } = applyScrapedContent(bakery(), options);
    expect(siteSpecSchema.parse(spec)).toEqual(spec);
    expect(spec.source).toEqual({ origin: "url", sourceUrl: `${ORIGIN}/` });
    expect(spec.meta).toMatchObject({
      id: "pending",
      name: "Fennel & Flour",
      language: "en-GB",
      status: "draft",
      version: 1,
      updatedAt: options.now,
      updatedBy: "user_1",
      seo: {
        titleTemplate: "%s | Fennel & Flour",
        description:
          "A family bakery in Bristol, baking sourdough and pastries every morning.",
      },
    });
    expect(spec.design).toEqual({
      template: DEFAULT_TEMPLATE.id,
      tokens: templateTokens(DEFAULT_TEMPLATE),
    });
    expect(spec.mediaLibrary).toEqual([]);
    // P7.6: the old addresses that are not the new pages' own.
    expect(spec.redirects).toEqual([
      { from: "/about-us", to: "/about" },
      { from: "/menu", to: "/services" },
    ]);
  });

  it("sets the pages, section ids, types, variants and order from code, and a footer on every page", () => {
    const { spec } = applyScrapedContent(bakery(), options);
    expect(
      spec.pages.map((p) => [
        p.id,
        p.slug,
        p.title,
        p.sections.map((s) => s.id),
      ]),
    ).toEqual([
      // P8.6b: a call to action on home, since contact has its own page.
      [
        "page_home",
        "",
        "Home",
        ["sec_home_hero", "sec_home_cta", "sec_home_footer"],
      ],
      ["page_about", "about", "About", ["sec_about_about", "sec_about_footer"]],
      [
        "page_services",
        "services",
        "Services",
        ["sec_services_services", "sec_services_footer"],
      ],
      [
        "page_contact",
        "contact",
        "Contact",
        ["sec_contact_contact", "sec_contact_footer"],
      ],
    ]);
    const all = spec.pages.flatMap((p) => p.sections);
    for (const section of all) {
      const type = section.type as keyof SiteTemplate["variants"];
      expect(section.variant).toBe(DEFAULT_TEMPLATE.variants[type]);
      expect(section.media).toEqual([]);
    }
    expect(all.find((s) => s.type === "footer")!.content).toEqual({
      copyright: "© 2026 Fennel & Flour",
    });
    expect(spec.navigation.header.map((l) => l.label)).toEqual([
      "Home",
      "About",
      "Services",
      "Contact",
    ]);
  });

  it("points the hero button at the contact page, with the model's label only", () => {
    const { spec } = applyScrapedContent(bakery(), options);
    const hero = spec.pages[0]!.sections[0]!;
    expect(hero.content).toEqual({
      heading: "Bread worth getting up for",
      subheading:
        "Sourdough, pastries and cakes from a family bakery in Bristol, baked before sunrise.",
      primaryButton: {
        label: "Visit Us",
        target: { kind: "page", pageId: "page_contact" },
      },
    });
  });

  it("takes the contact details from the source only", () => {
    const { plan, content } = bakery();
    // Even if a model's text slipped extra keys past the schema, they are not copied.
    const tampered = {
      ...content,
      contact: { ...content.contact!, phone: "+1 555 0100" },
    } as ScrapedContent;
    const { spec } = applyScrapedContent({ plan, content: tampered }, options);
    const contact = spec.pages[3]!.sections[0]!;
    expect(contact.content).toEqual({
      heading: "Visit us",
      intro:
        "We are open every day from 7am. Come in, call or send us an email.",
      email: "hello@fennel.example",
      phone: "+44 117 496 0000",
      address: "12 Mill Lane\nBristol",
    });
  });

  it("uses the model's SEO description only when the source had none, and the anchor when contact is on home", () => {
    const site = siteOf({
      "/": body(`<main><h1>Hi</h1><p>Hello there.</p>
        <p><a href="mailto:hi@bake.example">Write</a></p></main>`),
    });
    const plan = planScrapedSite(site);
    const content: ScrapedContent = {
      siteName: "Bake",
      seo: { description: "A bakery." },
      hero: { heading: "Hi", subheading: "Hello there.", buttonLabel: "Write" },
      contact: { heading: "Contact", intro: "Write to us." },
    };
    const { spec } = applyScrapedContent({ plan, content }, options);
    expect(spec.meta.seo.description).toBe("A bakery.");
    expect(spec.meta.language).toBe("en");
    expect(spec.pages[0]!.sections.map((s) => s.type)).toEqual([
      "hero",
      "contact",
      "footer",
    ]);
    expect(spec.pages[0]!.sections[0]!.content).toMatchObject({
      primaryButton: { target: { kind: "anchor", anchorId: "contact" } },
    });
  });

  it("lists the picture addresses per section id for P7.4, and adds none to the spec", () => {
    const { pictures, logo, spec } = applyScrapedContent(bakery(), options);
    expect(pictures.map((p) => p.sectionId)).toEqual([
      "sec_home_hero",
      "sec_about_about",
    ]);
    expect(logo?.src).toBe(`${ORIGIN}/img/logo.png`);
    expect(spec.meta.logo).toBeUndefined();
  });
});
