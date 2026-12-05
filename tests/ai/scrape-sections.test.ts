import { describe, expect, it } from "vitest";
import {
  applyScrapedContent,
  buildScrapeRequest,
  carryOverTeamWork,
  planScrapedSite,
  SCRAPE_LIMITS,
  SCRAPE_SLOTS,
  scrapedContentSchema,
  scrapeTool,
  scrapeUserPrompt,
  type ScrapedContent,
} from "@/ai";
import { sectionLabel } from "@/crm/generation/strings";
import { renderSiteHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import {
  DEFAULT_TEMPLATE,
  siteSpecSchema,
  type Section,
  type SiteSpec,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { body, siteOf, STUDIO, studioSite } from "./scrape-helpers";

// P8.6b: the URL path maps the source's text to the new section types:
// features, FAQ, testimonials, team, pricing, a CTA, and a custom section
// for home blocks no other section takes. Recorded (synthetic) answer only.

const NOW = "2026-12-04T10:00:00.000Z";
const answer = () =>
  structuredClone(
    loadClaudeFixture("scrape-mapping-studio").response.toolUses![0]!.input,
  ) as Record<string, unknown>;

function mapStudio(edit?: (content: Record<string, unknown>) => void) {
  const plan = planScrapedSite(studioSite());
  const raw = answer();
  edit?.(raw);
  const content = scrapedContentSchema(plan).parse(raw) as ScrapedContent;
  return {
    plan,
    ...applyScrapedContent(
      { plan, content },
      {
        sourceUrl: `${STUDIO}/`,
        siteId: "pending",
        now: NOW,
        updatedBy: "user_1",
      },
    ),
  };
}

/**
 * The recorded answer as loose data, to break it in many ways.
 * `any`: each case reaches into a different, deeply nested slot.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

const find = (spec: SiteSpec, type: string): Section | undefined =>
  spec.pages
    .flatMap((page) => page.sections)
    .find((section) => section.type === type);

describe("the plan finds every kind of source text", () => {
  it("offers the new slots, each in the template's home order", () => {
    for (const slot of [
      "features",
      "faq",
      "testimonials",
      "team",
      "pricing",
      "cta",
      "custom",
    ]) {
      expect(SCRAPE_SLOTS).toContain(slot);
      expect(DEFAULT_TEMPLATE.sectionOrder.home).toContain(slot);
    }
    expect(DEFAULT_TEMPLATE.variants).toMatchObject({
      features: "grid",
      testimonials: "grid",
      team: "grid",
      pricing: "cards",
    });
  });

  it("maps the studio: each page of a kind keeps a page (P8.7), the home blocks go on home, contact last", () => {
    const plan = planScrapedSite(studioSite());
    expect(plan.pages).toEqual([
      {
        pageId: "page_home",
        slug: "",
        slots: ["hero", "features", "about", "custom", "testimonials", "cta"],
      },
      { pageId: "page_services", slug: "services", slots: ["services"] },
      { pageId: "page_faq", slug: "faq", slots: ["faq"] },
      { pageId: "page_pricing", slug: "pricing", slots: ["pricing"] },
      { pageId: "page_team", slug: "team", slots: ["team"] },
      { pageId: "page_gallery", slug: "gallery", slots: ["gallery"] },
      { pageId: "page_contact", slug: "contact", slots: ["contact"] },
    ]);
  });

  it("gives each new slot its source text; a sub-heading feeds its parent's slot", () => {
    const plan = planScrapedSite(studioSite());
    const headings = (slot: keyof typeof plan.sources) =>
      plan.sources[slot]?.map((block) => block.heading);
    expect(headings("features")).toEqual([
      "Why choose us",
      "Small classes",
      "Mats provided",
    ]);
    expect(headings("faq")).toEqual([
      "Frequently asked questions",
      "Do I need experience?",
      "What should I bring?",
    ]);
    expect(headings("team")).toEqual([
      "Meet the team",
      "Asha Patel",
      "Tom Reed",
    ]);
    expect(headings("pricing")).toEqual([
      "Prices",
      "Drop-in",
      "Ten-class pass",
    ]);
    expect(headings("testimonials")).toEqual(["What our students say"]);
    expect(headings("custom")).toEqual(["The studio"]);
    expect(headings("about")).toEqual(["Our story"]);
    expect(headings("cta")).toBeUndefined();
  });

  it("sends a redirect from each old page whose address changed, and none from a page that kept it (P8.7)", () => {
    const { spec } = mapStudio();
    // /pricing, /team, /faq, /gallery and /contact are pages at the same address.
    expect(spec.redirects).toEqual([{ from: "/classes", to: "/services" }]);
  });

  it("puts no custom section on a site whose home blocks all fed the about (as before)", () => {
    const plan = planScrapedSite(
      siteOf({
        "/": body(`<main><h1>Fresh bread</h1><p>Baked daily.</p>
          <h2>Our oven</h2><p>Wood fired.</p></main>`),
      }),
    );
    expect(plan.slots).toEqual(["hero", "about"]);
  });

  it("has no CTA when contact is on home or missing", () => {
    const onHome = planScrapedSite(
      siteOf({
        "/": body(`<main><h1>Fresh bread</h1><p>Baked daily.</p>
          <h2>Contact</h2><p><a href="mailto:hi@bake.example">Write</a></p></main>`),
      }),
    );
    expect(onHome.slots).not.toContain("cta");
  });

  it("keeps the whole request small: the text of every slot together has a cap", () => {
    const long = "word ".repeat(400).trim();
    const part = (title: string) =>
      Array.from(
        { length: 8 },
        (_, i) => `<h2>${title} ${i}</h2><p>${long}</p><p>${long}</p>`,
      ).join("");
    const site = siteOf({
      "/": body(
        `<main><h1>Hello</h1><p>Welcome.</p>${part("Our story")}</main>`,
      ),
      "/services": body(`<main>${part("Service")}</main>`),
      "/pricing": body(`<main>${part("Price")}</main>`),
      "/team": body(`<main>${part("Person")}</main>`),
      "/faq": body(`<main>${part("Question")}</main>`),
      "/reviews": body(`<main>${part("Review")}</main>`),
    });
    const plan = planScrapedSite(site);
    const chars = Object.values(plan.sources)
      .flat()
      .flatMap((block) => [block!.heading, ...block!.paragraphs])
      .join("").length;
    expect(chars).toBeLessThanOrEqual(SCRAPE_LIMITS.totalChars);
    expect(
      JSON.stringify(buildScrapeRequest(plan, { model: "m", maxTokens: 1 }))
        .length,
    ).toBeLessThan(40_000);
  });
});

describe("the answer for the new slots", () => {
  const plan = planScrapedSite(studioSite());
  const schema = scrapedContentSchema(plan);

  it("accepts the recorded answer", () => {
    expect(schema.safeParse(answer()).success).toBe(true);
  });

  it("is strict plain text, and lists no more items than the source has", () => {
    const cases: [string, (a: Loose) => void][] = [
      ["html in a quote", (a) => (a.testimonials.items[0].quote = "<i>x</i>")],
      ["a link in a plan", (a) => (a.pricing.plans[0].button = { label: "x" })],
      ["a photo on a member", (a) => (a.team.members[0].photo = "img_1")],
      [
        "more FAQ items than the source asks",
        (a) => a.faq.items.push(...a.faq.items, ...a.faq.items),
      ],
      [
        "more custom blocks than the source has",
        (a) => a.custom.blocks.push(a.custom.blocks[0], a.custom.blocks[0]),
      ],
      ["a member with no role", (a) => delete a.team.members[0].role],
      [
        "a testimonial with no author",
        (a) => delete a.testimonials.items[0].author,
      ],
      ["a plan with no price", (a) => delete a.pricing.plans[0].price],
      ["a slot not planned", (a) => (a.blogPost = { heading: "x" })],
    ];
    for (const [name, edit] of cases) {
      const copy = answer() as Loose;
      edit(copy);
      expect(schema.safeParse(copy).success, name).toBe(false);
    }
  });

  it("lets the model say the source has none: an empty list is allowed", () => {
    const copy = answer() as Loose;
    copy.testimonials.items = [];
    copy.team.members = [];
    copy.pricing.plans = [];
    copy.faq.items = [];
    copy.features.items = [];
    copy.custom.blocks = [];
    expect(schema.safeParse(copy).success).toBe(true);
  });

  it("tells the model what each slot is, to copy quotes, names and prices from the source, and that a list may be empty", () => {
    const prompt = scrapeUserPrompt(plan);
    for (const slot of [
      "features",
      "faq",
      "testimonials",
      "team",
      "pricing",
      "custom",
      "cta",
    ]) {
      expect(prompt).toMatch(new RegExp(`^- ${slot}[ :]`, "m"));
    }
    expect(prompt).toMatch(/quote[^\n]*as the source gives it/i);
    expect(prompt).toMatch(/price[^\n]*as the source writes it/i);
    expect(prompt).toMatch(/empty list/i);
    const properties = scrapeTool(plan).input_schema.properties as object;
    expect(Object.keys(properties)).toEqual(
      expect.arrayContaining([
        "features",
        "faq",
        "testimonials",
        "team",
        "pricing",
        "custom",
        "cta",
      ]),
    );
  });
});

describe("the new sections in the spec", () => {
  it("builds a valid spec with every new type, the template's variants and ids from code", () => {
    const { spec } = mapStudio();
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
    const sections = spec.pages.map((page) => [
      page.slug,
      page.title,
      page.sections.map((s) => [s.id, s.type, s.variant]),
    ]);
    const footer = (key: string) => [`sec_${key}_footer`, "footer", "simple"];
    expect(sections).toEqual([
      [
        "",
        "Home",
        [
          ["sec_home_hero", "hero", "centered"],
          ["sec_home_features", "features", "grid"],
          ["sec_home_about", "about", "text"],
          ["sec_home_custom", "custom", "default"],
          ["sec_home_testimonials", "testimonials", "grid"],
          ["sec_home_cta", "cta", "banner"],
          footer("home"),
        ],
      ],
      [
        "services",
        "Services",
        [["sec_services_services", "services", "grid"], footer("services")],
      ],
      ["faq", "FAQ", [["sec_faq_faq", "faq", "accordion"], footer("faq")]],
      [
        "pricing",
        "Pricing",
        [["sec_pricing_pricing", "pricing", "cards"], footer("pricing")],
      ],
      ["team", "Team", [["sec_team_team", "team", "grid"], footer("team")]],
      [
        "gallery",
        "Gallery",
        [["sec_gallery_gallery", "gallery", "grid"], footer("gallery")],
      ],
      [
        "contact",
        "Contact",
        [["sec_contact_contact", "contact", "split"], footer("contact")],
      ],
    ]);
  });

  it("fills each section's content from the answer only, with no media and no links", () => {
    const { spec } = mapStudio();
    expect(find(spec, "pricing")?.content).toEqual({
      heading: "Prices",
      plans: [
        { name: "Drop-in", price: "£12", period: "per class", features: [] },
        {
          name: "Ten-class pass",
          price: "£100",
          description: "Valid for three months.",
          features: [],
        },
      ],
    });
    expect(find(spec, "team")?.content).toMatchObject({
      heading: "Meet the team",
      members: [
        { name: "Asha Patel", role: "Founder and lead teacher" },
        { name: "Tom Reed", role: "Teacher" },
      ],
    });
    expect(find(spec, "testimonials")?.content).toEqual({
      heading: "What our students say",
      items: [
        { quote: "The calmest hour of my week.", author: "Priya" },
        { quote: "Friendly teachers and a lovely room.", author: "Sam" },
      ],
    });
    expect(find(spec, "cta")?.content).toMatchObject({
      primaryButton: {
        label: "Find us",
        target: { kind: "page", pageId: "page_contact" },
      },
    });
    for (const section of spec.pages.flatMap((page) => page.sections)) {
      expect(section.media).toEqual([]);
    }
  });

  it("builds the custom section from heading and text blocks", () => {
    const { spec } = mapStudio((a) => {
      (a.custom as { blocks: unknown[] }).blocks.push({
        body: "Tea after every evening class.",
      });
    });
    expect(find(spec, "custom")?.content).toEqual({
      blocks: [
        { kind: "heading", heading: "The studio" },
        {
          kind: "text",
          body: "A bright room with space for ten mats, and a quiet corner for tea.",
        },
        { kind: "text", body: "Tea after every evening class." },
      ],
    });
  });

  it("leaves a section out, and says so, when the model found nothing for it", () => {
    const { spec, warnings } = mapStudio((a) => {
      (a.testimonials as { items: unknown[] }).items = [];
      (a.custom as { blocks: unknown[] }).blocks = [];
    });
    expect(find(spec, "testimonials")).toBeUndefined();
    expect(find(spec, "custom")).toBeUndefined();
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/testimonials/i),
        expect.stringMatching(/custom/i),
      ]),
    );
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("is drawn by the renderer", () => {
    const { spec } = mapStudio();
    const [home] = renderSiteHtml(spec, {
      sectionCss: readSectionCss(),
      links: "root",
      fonts: "none",
    });
    const html = home?.html ?? "";
    for (const text of [
      "Small classes",
      "The studio",
      "Asha Patel",
      "The calmest hour of my week.",
      "£100",
      "Do I need experience?",
      "Come to a class",
    ]) {
      expect(html).toContain(text);
    }
  });

  it("names the new sections in the words of the import screens", () => {
    expect(sectionLabel("features")).toBe("features");
    expect(sectionLabel("testimonials")).toBe("testimonials");
    expect(sectionLabel("team")).toBe("team");
    expect(sectionLabel("pricing")).toBe("prices");
    expect(sectionLabel("custom")).toBe("other text");
  });
});

describe("Import Again (P7.11) with the new sections", () => {
  it("replaces them with the fresh ones instead of keeping both", () => {
    const stored = mapStudio().spec;
    const fresh = mapStudio((a) => {
      (a.faq as { heading: string }).heading = "Your questions";
    }).spec;
    const { pages } = carryOverTeamWork(stored, fresh);
    const types = pages.flatMap((page) => page.sections.map((s) => s.type));
    expect(types.filter((t) => t === "faq")).toHaveLength(1);
    expect(types.filter((t) => t === "team")).toHaveLength(1);
    const faq = pages
      .flatMap((page) => page.sections)
      .find((s) => s.type === "faq")!;
    expect(faq.type === "faq" && faq.content.heading).toBe("Your questions");
  });
});

describe("Import Again keeps the team's work on the new sections", () => {
  it("keeps a team photo, a hidden section and a pricing button, by position; the text is new", () => {
    const stored = structuredClone(mapStudio().spec);
    stored.mediaLibrary = [
      {
        id: "img_asha",
        kind: "image",
        url: "/media/asha.jpg",
        alt: "Asha",
        width: 400,
        height: 400,
      },
    ];
    // P8.7: team and pricing have pages of their own; testimonials are on home.
    const all = stored.pages.flatMap((page) => page.sections);
    const team = all.find((s) => s.type === "team")!;
    team.media = ["img_asha"];
    if (team.type === "team") team.content.members[0]!.photo = "img_asha";
    const testimonials = all.find((s) => s.type === "testimonials")!;
    testimonials.visible = false;
    const pricing = all.find((s) => s.type === "pricing")!;
    if (pricing.type === "pricing") {
      pricing.content.plans[1]!.highlighted = true;
      pricing.content.plans[1]!.button = {
        label: "Buy a Pass",
        target: { kind: "page", pageId: "page_contact" },
      };
    }
    const fresh = mapStudio((a) => {
      (a.team as { heading: string }).heading = "Our teachers";
    }).spec;
    const { spec } = carryOverTeamWork(siteSpecSchema.parse(stored), fresh);
    const next = spec.pages.flatMap((page) => page.sections);
    const nextTeam = next.find((s) => s.type === "team")!;
    expect(nextTeam.media).toEqual(["img_asha"]);
    if (nextTeam.type !== "team") throw new Error("not a team");
    expect(nextTeam.content.heading).toBe("Our teachers");
    expect(nextTeam.content.members[0]).toMatchObject({
      name: "Asha Patel",
      photo: "img_asha",
    });
    expect(next.find((s) => s.type === "testimonials")!.visible).toBe(false);
    const nextPricing = next.find((s) => s.type === "pricing")!;
    if (nextPricing.type !== "pricing") throw new Error("not pricing");
    expect(nextPricing.content.plans[1]).toMatchObject({
      highlighted: true,
      button: { label: "Buy a Pass" },
    });
  });

  it("keeps a custom section the team built on (a picture or a button), and takes fresh text for one that is text only", () => {
    const stored = structuredClone(mapStudio().spec);
    stored.mediaLibrary = [
      {
        id: "img_room",
        kind: "image",
        url: "/media/room.jpg",
        alt: "The room",
        width: 800,
        height: 600,
      },
    ];
    const custom = stored.pages[0]!.sections.find((s) => s.type === "custom")!;
    custom.media = ["img_room"];
    if (custom.type === "custom") {
      custom.content.blocks.push({ kind: "image", image: "img_room" });
    }
    const fresh = mapStudio((a) => {
      (a.custom as { blocks: { heading?: string }[] }).blocks[0]!.heading =
        "Our room";
    }).spec;
    const kept = carryOverTeamWork(siteSpecSchema.parse(stored), fresh).spec;
    const keptCustom = kept.pages[0]!.sections.find(
      (s) => s.type === "custom",
    )!;
    expect(keptCustom.content).toEqual(custom.content);

    const plain = carryOverTeamWork(mapStudio().spec, fresh).spec;
    const plainCustom = plain.pages[0]!.sections.find(
      (s) => s.type === "custom",
    )!;
    expect(
      plainCustom.type === "custom" && plainCustom.content.blocks[0],
    ).toEqual({ kind: "heading", heading: "Our room" });
  });
});
