import { describe, expect, it } from "vitest";
import {
  applyScrapedContent,
  buildScrapeRequest,
  planScrapedSite,
  SCRAPE_LIMITS,
  scrapedContentSchema,
  scrapeUserPrompt,
  scrapePromptData,
  sectionIdOf,
} from "@/ai";
import { renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { siteSpecSchema } from "@/spec";
import { idSchema, pageSlugSchema } from "@/spec/primitives";
import { loadClaudeFixture } from "../mocks/claude";
import {
  bakerySite,
  body,
  DIRECTORY,
  directoryMapped,
  directorySite,
  siteOf,
  ORIGIN,
} from "./scrape-helpers";

// P8.7: every page read with text becomes a page of the new site: its own
// address (from the old path, made valid and unique), its blocks mapped to the
// best-fitting section types (a custom section for the rest), a link in the
// navigation and a redirect when the address changed. Recorded (synthetic)
// answer only; no AI call.

const answer = () =>
  structuredClone(
    loadClaudeFixture("scrape-mapping-directory").response.toolUses![0]!.input,
  ) as Record<string, unknown>;

const layout = (plan: ReturnType<typeof planScrapedSite>) =>
  plan.pages.map((p) => [p.pageId, p.slug, p.slots]);

describe("the plan keeps every page read", () => {
  it("gives each page with text a page of the new site, kinds at their own address, the rest at their old path, contact last", () => {
    const plan = planScrapedSite(directorySite());
    expect(layout(plan)).toEqual([
      ["page_home", "", ["hero", "custom", "cta"]],
      ["page_about", "about", ["about"]],
      ["page_faq", "faq", ["faq"]],
      // Pages no kind names, in the order they were read; blocks by kind,
      // in the order they first appear.
      ["page_plumbers", "plumbers", ["custom", "pricing"]],
      ["page_electricians", "electricians", ["custom", "faq"]],
      // Made valid: lower case, no extension, words joined by hyphens.
      ["page_areas-we-cover", "areas-we-cover", ["custom"]],
      // `/home` would be the home page's name: told apart.
      ["page_home-2", "home-2", ["custom"]],
      ["page_contact", "contact", ["contact"]],
    ]);
    // Only the slots of the home page and the kind pages are top-level keys.
    expect(plan.slots).toEqual([
      "hero",
      "custom",
      "cta",
      "about",
      "faq",
      "contact",
    ]);
  });

  it("titles a page from its old address's words, or its first heading when those name another page", () => {
    const plan = planScrapedSite(directorySite());
    const titles = Object.fromEntries(
      plan.pages.flatMap((p) => (p.own ? [[p.slug, p.own.title]] : [])),
    );
    expect(titles).toEqual({
      plumbers: "Plumbers",
      electricians: "Electricians",
      "areas-we-cover": "Areas We Cover",
      // "Home" is the home page's title.
      "home-2": "Welcome back",
    });
  });

  it("gives each page of its own its own source text, nothing from other pages", () => {
    const plan = planScrapedSite(directorySite());
    const plumbers = plan.pages.find((p) => p.slug === "plumbers")!.own!;
    expect(plumbers.sources.custom?.map((b) => b.heading)).toEqual([
      "Plumbers",
      "Leeds Pipe Co",
    ]);
    expect(plumbers.sources.pricing).toEqual([
      { heading: "Our prices", paragraphs: ["Call-out from £60."] },
    ]);
    // A question under a "Questions" heading stays on its page, not in the FAQ page.
    expect(plan.sources.faq?.map((b) => b.heading)).toEqual([
      "FAQ",
      "Is the list free?",
    ]);
    const electricians = plan.pages.find(
      (p) => p.slug === "electricians",
    )!.own!;
    expect(electricians.sources.faq?.map((b) => b.heading)).toEqual([
      "Questions",
      "Are they certified?",
    ]);
    expect(electricians.itemsMax.faq).toBe(3);
  });

  it("drops a page with no text, says so and sends its address home", () => {
    const { plan, spec, warnings } = directoryMapped();
    expect(plan.pages.map((p) => p.slug)).not.toContain("photos");
    expect(warnings).toContain(
      `Not used: ${DIRECTORY}/photos (the page has no text).`,
    );
    expect(spec.redirects).toContainEqual({ from: "/photos", to: "/" });
  });

  it("no longer says a page was not used when it has text", () => {
    const plan = planScrapedSite(
      siteOf({
        "/": body("<main><h1>Hi</h1><p>One.</p></main>"),
        "/blog/opening-day": body(
          "<main><h1>Opening day</h1><p>We opened.</p></main>",
        ),
      }),
    );
    expect(plan.warnings.join(" ")).not.toMatch(/Not used/);
    expect(plan.pages.map((p) => p.slug)).toEqual(["", "blog/opening-day"]);
    expect(plan.pages[1]!.pageId).toBe("page_blog_opening-day");
  });

  it("keeps a kind page whose section cannot be written as a page of its own (contact with no details)", () => {
    const plan = planScrapedSite(
      siteOf({
        "/": body("<main><h1>Hi</h1><p>One.</p></main>"),
        "/contact": body("<main><h1>Contact</h1><p>Use the form.</p></main>"),
      }),
    );
    expect(plan.slots).not.toContain("contact");
    expect(layout(plan)).toEqual([
      ["page_home", "", ["hero"]],
      ["page_contact", "contact", ["custom"]],
    ]);
  });

  it("makes every address valid, short enough for ids, and unique, and never takes a reserved one", () => {
    const long = `/${"very-long-words-".repeat(6)}end`;
    const plan = planScrapedSite(
      siteOf({
        "/": body("<main><h1>Hi</h1><p>One.</p></main>"),
        "/Caf%C3%A9-Corner/": body("<main><h1>Café</h1><p>Two.</p></main>"),
        "/cafe-corner.php": body("<main><h1>Again</h1><p>Three.</p></main>"),
        "/news/index.html": body("<main><h1>News</h1><p>Four.</p></main>"),
        "/2024": body("<main><h1>The year so far</h1><p>Five.</p></main>"),
        [long]: body("<main><h1>Long</h1><p>Six.</p></main>"),
        "/plumbers": body("<main><h1>Plumbers</h1><p>Seven.</p></main>"),
        "/%%%": body("<main><h1>Odd</h1><p>Eight.</p></main>"),
      }),
      undefined,
      { reserved: ["plumbers"] },
    );
    const slugs = plan.pages.map((p) => p.slug);
    expect(slugs.slice(0, 5)).toEqual([
      "",
      "cafe-corner",
      "cafe-corner-2",
      "news",
      "2024",
    ]);
    expect(slugs).toContain("plumbers-2");
    expect(slugs).not.toContain("plumbers");
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const page of plan.pages) {
      expect(pageSlugSchema.safeParse(page.slug).success).toBe(true);
      expect(idSchema.safeParse(page.pageId).success).toBe(true);
      for (const slot of page.slots) {
        const key = page.pageId.replace(/^page_/, "");
        expect(idSchema.safeParse(sectionIdOf(key, slot)).success).toBe(true);
      }
    }
    // A title from a heading when the address has no words.
    expect(plan.pages.find((p) => p.slug === "2024")!.own!.title).toBe(
      "The year so far",
    );
  });

  it("keeps the bakery as it was: its pages are all kinds", () => {
    const plan = planScrapedSite(bakerySite());
    expect(plan.pages.every((p) => p.own === undefined)).toBe(true);
    expect(plan.pages.map((p) => p.slug)).toEqual([
      "",
      "about",
      "services",
      "contact",
    ]);
  });
});

describe("the request stays within its limits", () => {
  const long = "word ".repeat(400).trim();
  const part = (title: string, n = 8) =>
    Array.from(
      { length: n },
      (_, i) => `<h2>${title} ${i}</h2><p>${long}</p><p>${long}</p>`,
    ).join("");
  const crowded = () =>
    siteOf({
      "/": body(
        `<main><h1>Hello</h1><p>Welcome.</p>${part("Our story")}</main>`,
      ),
      "/services": body(`<main>${part("Service")}</main>`),
      "/pricing": body(`<main>${part("Price")}</main>`),
      "/faq": body(`<main>${part("Question")}</main>`),
      "/one": body(`<main>${part("One")}</main>`),
      "/two": body(`<main>${part("Two")}</main>`),
      "/three": body(`<main>${part("Three")}</main>`),
      "/four": body(`<main>${part("Four")}</main>`),
      "/five": body(`<main>${part("Five")}</main>`),
      "/six": body(`<main>${part("Six")}</main>`),
    });

  it("caps the source text of every slot and every page together, and still gives each page some", () => {
    const plan = planScrapedSite(crowded());
    const charsOf = (blocks: { heading: string; paragraphs: string[] }[]) =>
      blocks.flatMap((b) => [b.heading, ...b.paragraphs]).join("").length;
    const own = plan.pages.filter((p) => p.own);
    expect(own.map((p) => p.slug)).toEqual([
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
    ]);
    const ownChars = own.map((p) =>
      charsOf(Object.values(p.own!.sources).flat()),
    );
    for (const chars of ownChars) expect(chars).toBeGreaterThan(0);
    const total =
      charsOf(Object.values(plan.sources).flat()) +
      ownChars.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(SCRAPE_LIMITS.totalChars);
    // Each page of its own is held to its share.
    for (const chars of ownChars) {
      expect(chars).toBeLessThanOrEqual(SCRAPE_LIMITS.slotChars);
    }
    expect(
      JSON.stringify(buildScrapeRequest(plan, { model: "m", maxTokens: 1 }))
        .length,
    ).toBeLessThan(SCRAPE_LIMITS.totalChars + 30_000);
  });

  it("caps each page's list at the items its source text has, at most the list cap", () => {
    const plan = planScrapedSite(crowded());
    for (const page of plan.pages.filter((p) => p.own)) {
      for (const most of Object.values(page.own!.itemsMax)) {
        expect(most).toBeGreaterThanOrEqual(1);
        expect(most).toBeLessThanOrEqual(SCRAPE_LIMITS.listItems);
      }
    }
  });
});

describe("the answer and the prompt", () => {
  it("asks for each page of its own under pages, keyed by its id, and nothing else", () => {
    const plan = planScrapedSite(directorySite());
    const schema = scrapedContentSchema(plan);
    expect(schema.safeParse(answer()).success).toBe(true);

    const extra = answer();
    (extra.pages as Record<string, unknown>).page_photos = {
      custom: { blocks: [{ body: "Invented." }] },
    };
    expect(schema.safeParse(extra).success).toBe(false);

    const wrongSlot = answer();
    (wrongSlot.pages as Record<string, Record<string, unknown>>)[
      "page_areas-we-cover"
    ]!.about = { heading: "About", body: "Invented." };
    expect(schema.safeParse(wrongSlot).success).toBe(false);

    const tooMany = answer();
    const faq = (
      tooMany.pages as Record<string, Record<string, { items: unknown[] }>>
    ).page_electricians!.faq!;
    faq.items = Array.from({ length: 4 }, () => faq.items[0]);
    expect(schema.safeParse(tooMany).success).toBe(false);

    const missing = answer();
    delete (missing.pages as Record<string, unknown>).page_plumbers;
    expect(schema.safeParse(missing).success).toBe(false);
  });

  it("has no pages key when every page is a kind", () => {
    const schema = scrapedContentSchema(planScrapedSite(bakerySite()));
    expect(Object.keys(schema.shape)).not.toContain("pages");
  });

  it("sends each page's title and source text, and says what to write for it", () => {
    const plan = planScrapedSite(directorySite());
    const data = scrapePromptData(plan) as {
      pages?: Record<string, { title: string; slots: Record<string, unknown> }>;
    };
    expect(Object.keys(data.pages ?? {})).toEqual([
      "page_plumbers",
      "page_electricians",
      "page_areas-we-cover",
      "page_home-2",
    ]);
    expect(data.pages!.page_plumbers!.title).toBe("Plumbers");
    expect(Object.keys(data.pages!.page_plumbers!.slots)).toEqual([
      "custom",
      "pricing",
    ]);
    const prompt = scrapeUserPrompt(plan);
    expect(prompt).toContain('pages.page_plumbers (the page "Plumbers")');
    expect(prompt).toContain("from pages.page_plumbers.slots.pricing");
    // No address of the old site is sent.
    expect(prompt).not.toContain(DIRECTORY);
    expect(prompt).not.toContain(ORIGIN);
  });
});

describe("the mapped site", () => {
  it("builds every page with its sections, title and a header link, valid", () => {
    const { spec } = directoryMapped();
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const pages = spec.pages.map((p) => [
      p.slug,
      p.title,
      p.sections.map((s) => s.type),
    ]);
    expect(pages).toEqual([
      ["", "Home", ["hero", "custom", "cta", "footer"]],
      ["about", "About", ["about", "footer"]],
      ["faq", "FAQ", ["faq", "footer"]],
      ["plumbers", "Plumbers", ["custom", "pricing", "footer"]],
      ["electricians", "Electricians", ["custom", "faq", "footer"]],
      ["areas-we-cover", "Areas We Cover", ["custom", "footer"]],
      ["home-2", "Welcome back", ["custom", "footer"]],
      ["contact", "Contact", ["contact", "footer"]],
    ]);
    expect(spec.navigation.header.map((link) => link.label)).toEqual(
      spec.pages.map((p) => p.title),
    );
    const plumbers = spec.pages.find((p) => p.slug === "plumbers")!;
    expect(plumbers.sections.map((s) => s.id)).toEqual([
      "sec_plumbers_custom",
      "sec_plumbers_pricing",
      "sec_plumbers_footer",
    ]);
    expect(plumbers.sections[1]!.content).toMatchObject({
      heading: "Our prices",
      plans: [{ name: "Call-out", price: "From £60" }],
    });
  });

  it("redirects only the addresses that changed", () => {
    const { spec } = directoryMapped();
    // `/electricians/` is `/electricians` once the slash goes: no redirect.
    expect(spec.redirects).toEqual([
      { from: "/Areas_We_Cover.html", to: "/areas-we-cover" },
      { from: "/home", to: "/home-2" },
      { from: "/photos", to: "/" },
    ]);
  });

  it("leaves out a page whose every list came back empty, with its link, and sends its address home", () => {
    const plan = planScrapedSite(directorySite());
    const raw = answer();
    const pages = raw.pages as Record<string, Record<string, unknown>>;
    pages["page_areas-we-cover"] = { custom: { blocks: [] } };
    const { spec, warnings } = applyScrapedContent(
      {
        plan,
        content: scrapedContentSchema(plan).parse(raw),
      },
      {
        sourceUrl: `${DIRECTORY}/`,
        siteId: "pending",
        now: "2026-12-05T10:00:00.000Z",
        updatedBy: "user_1",
      },
    );
    expect(spec.pages.map((p) => p.slug)).not.toContain("areas-we-cover");
    expect(spec.navigation.header.map((l) => l.label)).not.toContain(
      "Areas We Cover",
    );
    expect(spec.redirects).toContainEqual({
      from: "/Areas_We_Cover.html",
      to: "/",
    });
    expect(warnings.join(" ")).toMatch(/Areas We Cover/);
  });

  it("renders every page", () => {
    const { spec } = directoryMapped();
    const files = renderSiteHtml(spec, {
      sectionCss: readSectionCss(),
      links: "root",
      fonts: "none",
    });
    expect(files.map((f) => f.slug)).toEqual(spec.pages.map((p) => p.slug));
    const html = (slug: string) => files.find((f) => f.slug === slug)!.html;
    expect(html("plumbers")).toContain("Leeds Pipe Co");
    expect(html("areas-we-cover")).toContain("Leeds, Bradford and Wakefield.");
    expect(html("home-2")).toContain("Welcome back");
  });
});

describe("pictures of a page of its own", () => {
  it("are offered to the picture import for its section, never the hero's again", () => {
    const site = siteOf({
      "/": body(
        '<main><h1>Hi</h1><p>One.</p><img src="/img/hero.jpg" alt="Hero"></main>',
      ),
      "/workshop": body(`<main><h1>The workshop</h1><p>Two.</p>
        <h2>Our story</h2><p>Three.</p>
        <img src="/img/bench.jpg" alt="The bench"><img src="/img/hero.jpg" alt="Hero"></main>`),
    });
    const plan = planScrapedSite(site);
    const workshop = plan.pages.find((p) => p.slug === "workshop")!;
    expect(workshop.slots).toEqual(["custom", "about"]);
    expect(workshop.own!.pictures.about).toEqual([
      { src: `${ORIGIN}/img/bench.jpg`, alt: "The bench" },
    ]);
    const content = scrapedContentSchema(plan).parse({
      siteName: "Hi",
      seo: { description: "A site." },
      hero: { heading: "Hi", subheading: "One." },
      pages: {
        page_workshop: {
          custom: { blocks: [{ heading: "The workshop", body: "Two." }] },
          about: { heading: "Our story", body: "Three." },
        },
      },
    });
    const { pictures } = applyScrapedContent(
      { plan, content },
      {
        sourceUrl: `${ORIGIN}/`,
        siteId: "pending",
        now: "2026-12-05T10:00:00.000Z",
        updatedBy: "user_1",
      },
    );
    expect(pictures).toContainEqual({
      sectionId: "sec_workshop_about",
      images: [{ src: `${ORIGIN}/img/bench.jpg`, alt: "The bench" }],
    });
  });
});
