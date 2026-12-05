import { describe, expect, it } from "vitest";
import {
  planScrapedSite,
  SCRAPE_LIMITS,
  ScrapeMappingError,
  scrapedContentSchema,
} from "@/ai";
import { DEFAULT_TEMPLATE, type SiteTemplate } from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import {
  ABOUT,
  bakerySite,
  body,
  CONTACT,
  HOME,
  MENU,
  ORIGIN,
  siteOf,
} from "./scrape-helpers";

// P7.3: which pages and sections a scraped site becomes is decided in code
// (`planScrapedSite`), so the model writes text for fixed slots only and can
// invent no page, link or contact detail.

const fixtureInput = (name: string) =>
  structuredClone(
    loadClaudeFixture(name).response.toolUses![0]!.input,
  ) as Record<string, unknown>;

describe("planScrapedSite", () => {
  it("gives each slot the page the source had for it, in the template's order, with the hero button to the contact page", () => {
    const plan = planScrapedSite(bakerySite());
    expect(plan.pages).toEqual([
      // P8.6b: a call to action on home, since contact has its own page.
      { pageId: "page_home", slug: "", slots: ["hero", "cta"] },
      { pageId: "page_about", slug: "about", slots: ["about"] },
      { pageId: "page_services", slug: "services", slots: ["services"] },
      { pageId: "page_contact", slug: "contact", slots: ["contact"] },
    ]);
    expect(plan.slots).toEqual(["hero", "cta", "about", "services", "contact"]);
    expect(plan.heroButton).toEqual({ kind: "page", pageId: "page_contact" });
    expect(plan.template).toBe(DEFAULT_TEMPLATE);
    expect(plan.language).toBe("en-GB");
  });

  it("takes contact details and the SEO description from the source, and keeps picture addresses for P7.4", () => {
    const plan = planScrapedSite(bakerySite());
    expect(plan.contact).toEqual({
      email: "hello@fennel.example",
      phone: "+44 117 496 0000",
      address: "12 Mill Lane\nBristol",
    });
    // The home page has a description, so the model is not asked for one.
    expect(plan.writeSeo).toBe(false);
    expect(plan.seoDescription).toBe(
      "A family bakery in Bristol, baking sourdough and pastries every morning.",
    );
    expect(plan.logo).toEqual({
      src: `${ORIGIN}/img/logo.png`,
      alt: "Fennel & Flour logo",
    });
    expect(plan.pictures.hero).toEqual([
      { src: `${ORIGIN}/img/loaf.jpg`, alt: "A sourdough loaf" },
    ]);
    expect(plan.pictures.about).toEqual([
      { src: `${ORIGIN}/img/oven.jpg`, alt: "The oven" },
    ]);
  });

  it("gives each slot its source text: the home's first heading for the hero, the menu's three dishes for services", () => {
    const plan = planScrapedSite(bakerySite());
    expect(plan.sources.hero?.[0]).toEqual({
      heading: "Bread worth getting up for",
      paragraphs: ["Sourdough, pastries and cakes, baked before sunrise."],
    });
    expect(plan.sources.services?.map((b) => b.heading)).toEqual([
      "Our menu",
      "Bread",
      "Pastries",
      "Cakes",
    ]);
    expect(plan.servicesMax).toBe(3);
    // Contact details in the text are replaced before anything is sent.
    expect(plan.sources.about?.[0]?.paragraphs[1]).toBe(
      "Call us on [phone] or write to [email] to book a tour.",
    );
    expect(plan.sources.contact?.[0]?.paragraphs).toEqual([
      "Open every day from 7am.",
      "[address]",
      "[phone]",
    ]);
    expect(plan.site.title).toBe("Fennel & Flour | Bristol bakery");
  });

  it("puts a slot on the home page when the source had no page for it, found by the block's heading", () => {
    const site = siteOf({
      "/": body(`<main><h1>Fresh bread</h1><p>Baked daily.</p>
        <h2>Our story</h2><p>A family bakery since 2014.</p>
        <h2>What we offer</h2><p>Bread.</p><p>Cakes.</p>
        <h2>Contact</h2><p><a href="mailto:hi@bake.example">Write to us</a></p></main>`),
    });
    const plan = planScrapedSite(site);
    expect(plan.pages).toEqual([
      {
        pageId: "page_home",
        slug: "",
        slots: ["hero", "services", "about", "contact"],
      },
    ]);
    expect(plan.heroButton).toEqual({ kind: "anchor" });
    expect(plan.contact).toEqual({ email: "hi@bake.example" });
    expect(plan.servicesMax).toBe(2);
  });

  it("refuses a site with no text to write from (an empty page), before any AI call", () => {
    const empty = siteOf({ "/": "<html><body></body></html>" });
    expect(() => planScrapedSite(empty)).toThrow(ScrapeMappingError);
    try {
      planScrapedSite(empty);
    } catch (error) {
      expect((error as ScrapeMappingError).code).toBe("no_text");
    }
    // A title alone is not enough: the model would have to invent the rest.
    const titleOnly = siteOf({ "/": body("<main><img src='/a.jpg'></main>") });
    expect(() => planScrapedSite(titleOnly)).toThrow(ScrapeMappingError);
  });

  it("maps a page with no headings: one block feeds the hero, and the about when it has more than one paragraph", () => {
    const site = siteOf({
      "/": body(
        "<main><p>Fresh bread every day.</p><p>We are a small family bakery.</p><p>We bake with local flour.</p></main>",
      ),
    });
    const plan = planScrapedSite(site);
    expect(plan.slots).toEqual(["hero", "about"]);
    expect(plan.sources.hero?.[0]?.heading).toBe("");
    expect(plan.sources.about?.[0]?.paragraphs).toHaveLength(3);
    expect(plan.heroButton).toBeNull();
    expect(plan.writeSeo).toBe(true);
    expect(plan.language).toBe("en");
  });

  it("caps what a page with many sections sends: blocks, paragraphs, characters and service items", () => {
    const long = "word ".repeat(400).trim();
    const sections = Array.from(
      { length: 40 },
      (_, i) =>
        `<h2>Service ${i + 1}</h2><p>${long}</p><p>${long}</p><p>${long}</p><p>${long}</p><p>${long}</p><p>${long}</p><p>${long}</p>`,
    ).join("");
    const site = siteOf({
      "/": body("<main><h1>Hello</h1><p>Welcome.</p></main>"),
      "/services": body(`<main>${sections}</main>`),
    });
    const plan = planScrapedSite(site);
    const services = plan.sources.services!;
    expect(services.length).toBeLessThanOrEqual(SCRAPE_LIMITS.blocksPerSlot);
    for (const block of services) {
      expect(block.paragraphs.length).toBeLessThanOrEqual(
        SCRAPE_LIMITS.paragraphsPerBlock,
      );
      for (const paragraph of block.paragraphs) {
        expect(paragraph.length).toBeLessThanOrEqual(
          SCRAPE_LIMITS.paragraphChars,
        );
      }
    }
    const chars = services
      .flatMap((b) => [b.heading, ...b.paragraphs])
      .join("").length;
    expect(chars).toBeLessThanOrEqual(SCRAPE_LIMITS.slotChars);
    // Items are counted from the text that is sent, never more than the cap.
    expect(plan.servicesMax).toBeGreaterThanOrEqual(1);
    expect(plan.servicesMax).toBeLessThanOrEqual(SCRAPE_LIMITS.serviceItems);
  });

  it("leaves contact out when the source gives no email, phone or address, even with a contact page, and says so", () => {
    const site = siteOf({
      "/": HOME.replace(/<a href="mailto:[^"]*">[^<]*<\/a>/, ""),
      "/contact": body("<main><h1>Contact</h1><p>Use the form.</p></main>"),
    });
    const plan = planScrapedSite(site);
    expect(plan.slots).not.toContain("contact");
    // P8.7: the contact page's text is kept on a page of its own.
    expect(plan.pages.map((p) => [p.slug, p.slots])).toEqual([
      ["", ["hero"]],
      ["contact", ["custom"]],
    ]);
    expect(plan.heroButton).toBeNull();
    expect(plan.contact).toEqual({});
    expect(plan.warnings).toContain(
      "The site gives no email, phone or address, so it has no contact section.",
    );
  });

  it("says which pages it did not use: since P8.7, only pages with no text", () => {
    const site = siteOf({
      "/": HOME,
      "/blog/opening-day": body(
        "<main><h1>Opening day</h1><p>We opened.</p></main>",
      ),
      "/blank": body('<main><img src="/img/a.jpg" alt=""></main>'),
    });
    const plan = planScrapedSite(site);
    expect(plan.warnings).toContain(
      `Not used: ${ORIGIN}/blank (the page has no text).`,
    );
    expect(plan.warnings.join(" ")).not.toContain("opening-day");
  });

  it("follows the template it is given for the home page's order", () => {
    const template: SiteTemplate = {
      ...DEFAULT_TEMPLATE,
      sectionOrder: {
        ...DEFAULT_TEMPLATE.sectionOrder,
        home: ["contact", "about", "services", "hero"],
      },
    };
    const site = siteOf({
      "/": body(`<main><h1>Hi</h1><p>One.</p><h2>About us</h2><p>Two.</p>
        <h2>Services</h2><p>Three.</p><p><a href="tel:0117 496 0000">Call</a></p></main>`),
    });
    expect(planScrapedSite(site, template).pages[0]!.slots).toEqual([
      "contact",
      "about",
      "services",
      "hero",
    ]);
  });

  it("uses the language of the home page when it is a valid tag, else en", () => {
    expect(
      planScrapedSite(siteOf({ "/": body("<p>Hola.</p>", "es") })).language,
    ).toBe("es");
    expect(
      planScrapedSite(siteOf({ "/": body("<p>Hi.</p>", "not a tag!") }))
        .language,
    ).toBe("en");
  });

  it("reads the about, menu and contact pages whatever the order of the crawl", () => {
    const plan = planScrapedSite(
      siteOf({
        "/": HOME,
        "/contact": CONTACT,
        "/menu": MENU,
        "/about-us": ABOUT,
      }),
    );
    expect(plan.slots).toEqual(["hero", "cta", "about", "services", "contact"]);
  });
});

describe("scrapedContentSchema", () => {
  const plan = () => planScrapedSite(bakerySite());

  it("accepts plain text for every planned slot (the synthetic fixture)", () => {
    const parsed = scrapedContentSchema(plan()).safeParse(
      fixtureInput("scrape-mapping-bakery"),
    );
    expect(parsed.success).toBe(true);
  });

  it("refuses HTML, invented slots, invented contact details and too many items", () => {
    const parsed = scrapedContentSchema(plan()).safeParse(
      fixtureInput("scrape-mapping-bakery-invalid"),
    );
    expect(parsed.success).toBe(false);
    const paths = parsed.error!.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(
      expect.arrayContaining(["about.body", "services.items", "contact", ""]),
    );
    const messages = parsed.error!.issues.map((i) => i.message).join(" ");
    expect(messages).toMatch(/no HTML/);
    expect(messages).toMatch(/pricing/);
    expect(messages).toMatch(/phone/);
  });

  it("enforces the length limits", () => {
    const input = fixtureInput("scrape-mapping-bakery");
    (input.hero as Record<string, string>).heading = "x".repeat(81);
    (input as Record<string, string>).siteName = "y".repeat(81);
    const parsed = scrapedContentSchema(plan()).safeParse(input);
    expect(parsed.error!.issues.map((i) => i.path.join("."))).toEqual(
      expect.arrayContaining(["hero.heading", "siteName"]),
    );
  });

  it("asks only for the planned slots: no contact, no button label and a required seo description when the plan says so", () => {
    const noContact = planScrapedSite(
      siteOf({ "/": body("<main><h1>Hi</h1><p>One.</p><p>Two.</p></main>") }),
    );
    const schema = scrapedContentSchema(noContact);
    expect(Object.keys(schema.shape).sort()).toEqual(
      ["about", "hero", "seo", "siteName"].sort(),
    );
    const base = {
      siteName: "Hi",
      hero: { heading: "Hi", subheading: "One." },
      about: { heading: "About", body: "Two." },
      seo: { description: "A site." },
    };
    expect(schema.safeParse(base).success).toBe(true);
    expect(
      schema.safeParse({ ...base, hero: { ...base.hero, buttonLabel: "Go" } })
        .success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...base, contact: { heading: "C", intro: "I" } })
        .success,
    ).toBe(false);
    const { seo, ...withoutSeo } = base;
    void seo;
    expect(schema.safeParse(withoutSeo).success).toBe(false);
  });
});
