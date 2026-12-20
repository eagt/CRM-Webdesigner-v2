import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  siteSpecSchema,
  type SectionType,
  type SiteSpec,
  sectionVariants,
} from "@/spec";

/**
 * The `variants` dev site (P2.10): one page per section variant, at
 * `/dev/site/variants/<type>-<variant>`, so the screenshot tests can look at each
 * variant on its own, with content that is meant to be awkward: long words in
 * headings, buttons with long labels, many cards, a portrait photo.
 *
 * It is a real `SiteSpec` (parsed with `siteSpecSchema`, so a variant that the
 * schema refuses fails the build) made from two fixtures, which keeps the
 * media, forms and footer links the sections need: `valid-studio` supplies the
 * media library, forms and navigation, `valid-small` the design tokens. It lives
 * in the dev site, not in `tests/fixtures/spec`, because the other tests treat
 * every `valid-*.json` there as a complete fixture. Read at build time only.
 */
const DIR = join(process.cwd(), "tests", "fixtures", "spec");

export const VARIANTS_FIXTURE = "variants";

type Section = SiteSpec["pages"][number]["sections"][number];

const read = (name: string): SiteSpec =>
  siteSpecSchema.parse(
    JSON.parse(readFileSync(join(DIR, `${name}.json`), "utf8")),
  );

const home = { kind: "page", pageId: "page_home" } as const;

/** A German compound a real site could use: 31 letters, no break point. */
const LONG_WORD = "Wirtschaftsprüfungsgesellschaft";

const cards = [
  ["Brand identity", "A mark, a palette and the rules to use them."],
  [
    `${LONG_WORD} reports`,
    "Annual reports that people read to the last page, set in two colours.",
  ],
  ["Websites", "Fast, accessible sites your team can edit on their own."],
  ["Packaging", "Boxes, labels and the unboxing moment."],
  ["Signage", "Wayfinding that works in the dark and in the rain."],
  ["Motion", "Short films and animated logos for screens of any size."],
  [
    "Workshops",
    "Two days with your team to agree what the brand stands for, before a line is drawn.",
  ],
] as const;

function section(
  type: SectionType,
  variant: string,
  content: Section["content"],
  media: string[] = [],
  extra: Partial<Section> = {},
): Section {
  return {
    id: `sec_${type}_${variant}`,
    type,
    variant,
    content,
    media,
    visible: true,
    ...extra,
  } as Section;
}

const longButton = {
  label: "Book a free thirty-minute discovery call",
  target: home,
};

/** [slug, section] for every implemented variant, and the contact without a form. */
function variantSections(): [string, Section][] {
  const out: [string, Section][] = [];
  const hero = {
    heading: `Design for every ${LONG_WORD} you can think of`,
    subheading:
      "Identity, web and packaging for ambitious teams who want to be remembered for the right reasons.",
    primaryButton: longButton,
    secondaryButton: { label: "Our work", target: home },
  };
  for (const variant of sectionVariants.hero)
    out.push([
      `hero-${variant}`,
      section("hero", variant, { ...hero, visual: "img_team" }, ["img_team"], {
        anchorId: "top",
      }),
    ]);
  const about = {
    heading: "Our story, told in three parts",
    body: `We started in a spare room in 2012.\n\nToday we are twelve people, one dog and a ${LONG_WORD}-sized pile of sketchbooks.\n\nEverything we make starts on paper.`,
  };
  for (const variant of sectionVariants.about)
    out.push([
      `about-${variant}`,
      section(
        "about",
        variant,
        variant === "text" ? about : { ...about, visual: "img_work_2" },
        variant === "text" ? [] : ["img_work_2"],
      ),
    ]);
  const items = cards.map(([title, description], i) => ({
    title,
    description,
    ...(i % 2 === 0 ? { image: "img_work_1" } : {}),
    ...(i === 0 ? { button: longButton } : {}),
  }));
  for (const variant of sectionVariants.services)
    out.push([
      `services-${variant}`,
      section(
        "services",
        variant,
        {
          heading: "What we do",
          intro:
            "Seven ways we can help, from a single logo to a whole launch.",
          items,
        },
        ["img_work_1"],
      ),
    ]);
  const features = cards.slice(0, 5).map(([title, description], i) => ({
    title,
    description,
    ...(i < 3 ? { image: i % 2 === 0 ? "img_work_1" : "img_work_2" } : {}),
  }));
  for (const variant of sectionVariants.features)
    out.push([
      `features-${variant}`,
      section(
        "features",
        variant,
        {
          heading: "Why teams come back to us",
          intro: "Five things that stay the same on every project.",
          items: features,
        },
        ["img_work_1", "img_work_2"],
      ),
    ]);
  const cta = {
    heading: `Ready for a ${LONG_WORD} of a launch?`,
    body: "Tell us what you are planning. We reply within one working day.",
    primaryButton: longButton,
    secondaryButton: { label: "See our work", target: home },
  };
  for (const variant of sectionVariants.cta) {
    out.push([
      `cta-${variant}`,
      section("cta", variant, { ...cta, visual: "img_team" }, ["img_team"]),
    ]);
  }
  out.push([
    "cta-card-no-visual",
    section("cta", "card", {
      heading: cta.heading,
      body: cta.body,
      primaryButton: cta.primaryButton,
    }),
  ]);
  const quotes = [
    {
      quote:
        "They listened for a whole morning before drawing anything. The new identity feels like us, only sharper.",
      author: "Maya Okafor",
      role: "Founder, Okafor & Daughters",
      avatar: "img_maya",
    },
    {
      quote: `Our ${LONG_WORD} finally has a website people enjoy using.`,
      author: "Lena Brandt",
      role: "Partner",
      avatar: "img_lena",
    },
    { quote: "On time, on budget, and kind.", author: "Sam" },
  ];
  for (const variant of sectionVariants.testimonials)
    out.push([
      `testimonials-${variant}`,
      section(
        "testimonials",
        variant,
        { heading: "What our clients say", items: quotes },
        ["img_maya", "img_lena"],
      ),
    ]);
  out.push([
    "testimonials-single-no-heading",
    section("testimonials", "single", { items: quotes.slice(0, 1) }, [
      "img_maya",
    ]),
  ]);
  const questions = [
    [
      "How long does a brand identity take?",
      "Usually six to eight weeks, from the first workshop to the final files.",
    ],
    [
      `Can you work with our ${LONG_WORD}'s existing guidelines?`,
      "Yes. We start from what you have and change only what needs to change.\n\nWe will tell you plainly if something is holding you back.",
    ],
    ["Do you work outside London?", "Yes, with teams all over Europe."],
  ].map(([question, answer]) => ({ question, answer }));
  for (const variant of sectionVariants.faq)
    out.push([
      `faq-${variant}`,
      section("faq", variant, {
        heading: "Questions we hear a lot",
        intro: "If yours is not here, ask us.",
        items: questions,
      }),
    ]);
  const plans = [
    {
      name: "Starter",
      price: "£900",
      description: "A logo and the basics, for a new business.",
      features: [
        "Logo in three versions",
        "Colour palette",
        "One round of changes",
      ],
      button: { label: "Choose Starter", target: home },
    },
    {
      name: "Studio",
      price: "£4,500",
      period: "per project",
      description: `The full identity, ready for a ${LONG_WORD}.`,
      features: [
        "Everything in Starter",
        "Type and image guidelines",
        "Templates for print and social",
        "Three rounds of changes",
      ],
      highlighted: true,
      button: longButton,
    },
    {
      name: "Retainer",
      price: "From £1,200",
      period: "per month",
      features: [],
    },
  ];
  for (const variant of sectionVariants.pricing)
    out.push([
      `pricing-${variant}`,
      section("pricing", variant, {
        heading: "Simple, fixed prices",
        intro: "No hourly rates, no surprises.",
        plans,
        note: "Prices exclude VAT.",
      }),
    ]);
  const members = [
    {
      name: "Maya Okafor",
      role: "Creative director",
      bio: "Twenty years of brands, from bakeries to banks.",
      photo: "img_maya",
    },
    {
      name: "Lena Brandt",
      role: `Head of ${LONG_WORD} relations`,
      bio: "Keeps every project on time and every client in the loop.",
      photo: "img_lena",
    },
    { name: "Sam Ito", role: "Designer" },
    { name: "Jo Park", role: "Developer", photo: "img_team" },
  ];
  for (const variant of sectionVariants.team)
    out.push([
      `team-${variant}`,
      section(
        "team",
        variant,
        { heading: "The people", intro: "Small on purpose.", members },
        ["img_maya", "img_lena", "img_team"],
      ),
    ]);
  for (const variant of sectionVariants.gallery)
    out.push([
      `gallery-${variant}`,
      section("gallery", variant, {
        heading: "Recent work",
        galleryId: "gal_work",
      }),
    ]);
  out.push([
    "gallery-grid-empty",
    section("gallery", "grid", { galleryId: "gal_empty" }),
  ]);
  const custom: Extract<Section, { type: "custom" }>["content"] = {
    blocks: [
      { kind: "heading", heading: `How a ${LONG_WORD} rebrand works` },
      {
        kind: "text",
        body: "Every project runs in three stages, and you see the work at the end of each one.\n\nNothing goes to print until you have signed it off.",
      },
      { kind: "image", image: "img_work_2" },
      { kind: "button", label: "Our process", target: home },
      { kind: "button", label: longButton.label, target: home },
      {
        kind: "columns",
        columns: [
          {
            blocks: [
              { kind: "heading", heading: "Listen" },
              { kind: "text", body: "A morning with your team, no slides." },
              { kind: "image", image: "img_work_1" },
            ],
          },
          {
            blocks: [
              { kind: "heading", heading: "Draw" },
              {
                kind: "text",
                body: "Three routes, each argued for in plain words.",
              },
              { kind: "button", label: "See an example", target: home },
            ],
          },
        ],
      },
    ],
  };
  out.push([
    "custom-default",
    section("custom", "default", custom, ["img_work_1", "img_work_2"]),
  ]);
  out.push([
    "custom-default-three-columns",
    section("custom", "default", {
      blocks: [
        {
          kind: "columns",
          columns: [
            ["Listen", "A morning with your team."],
            ["Draw", `Three routes for your ${LONG_WORD}.`],
            ["Deliver", "Files, guidelines and a launch plan."],
          ].map(([h = "", body = ""]) => ({
            blocks: [
              { kind: "heading" as const, heading: h },
              { kind: "text" as const, body },
            ],
          })),
        },
      ],
    }),
  ]);
  const details = {
    heading: "Say hello",
    intro: "We answer every message within one working day.",
    email: "hello@studio-north.example",
    phone: "+44 20 7946 0000",
    address: "12 Long Lane\nLondon EC1A 9AA",
    hours: [
      { days: "Monday to Friday", time: "9am to 6pm" },
      { days: "Saturday", time: "By appointment" },
    ],
  };
  for (const variant of sectionVariants.contact) {
    out.push([
      `contact-${variant}`,
      section("contact", variant, { ...details, formId: "form_enquiry" }),
    ]);
    out.push([
      `contact-${variant}-no-form`,
      section("contact", variant, details),
    ]);
  }
  // The blog's post list (P8.4a); its posts are in `VARIANT_POSTS`. The slug
  // is the type in lowercase words: a page slug has no capital letters.
  for (const variant of sectionVariants.blogPost)
    out.push([
      `blog-post-${variant}`,
      section("blogPost", variant, {
        heading: "Notes from the studio",
        intro: "What we are working on, and what we learnt doing it.",
      }),
    ]);
  for (const variant of sectionVariants.footer)
    out.push([
      `footer-${variant}`,
      section(
        "footer",
        variant,
        {
          logo: "img_icon",
          tagline: "Design that gets remembered.",
          copyright: "© 2026 Studio North Ltd. All rights reserved.",
        },
        ["img_icon"],
      ),
    ]);
  return out;
}

/**
 * The posts of the `variants` blog (P8.4a): one with everything (a long word
 * in the title, a cover, a category, tags and a Markdown body using every
 * element), one with nothing optional but its category, and a draft, which
 * never renders (its category, with no published post, has no page: P8.8).
 */
const VARIANT_POSTS: SiteSpec["blog"]["posts"] = [
  {
    id: "post_full",
    slug: "a-rebrand-in-three-stages",
    title: `How a ${LONG_WORD} rebrand works, in three stages`,
    date: "2026-11-02",
    author: "Maya Okafor",
    category: "Process",
    tags: ["branding", "process", LONG_WORD.toLowerCase()],
    excerpt:
      "Every project runs in three stages, and you see the work at the end of each one.",
    cover: "img_work_1",
    body: [
      "Every project runs in three stages. Nothing goes to print until you have signed it off.",
      "",
      "## Listen",
      "",
      "A morning with your team, **no slides**. We ask about the customers you *want*, not only the ones you have.",
      "",
      "- Who you are for",
      "- What you will never do",
      "- Where the brand will live",
      "",
      "## Draw",
      "",
      "1. Three routes, each argued for in plain words",
      "2. One route, refined",
      "",
      "> The best brief we ever had was one sentence long.",
      "",
      "### The files",
      "",
      "Logos come as `svg` and `png`; read more on [our process page](https://studio-north.example/process).",
      "",
      "```",
      "brand/",
      "  logo.svg",
      "  colours.pdf",
      "```",
    ].join("\n"),
    status: "published",
  },
  {
    id: "post_plain",
    slug: "we-moved",
    title: "We moved",
    date: "2026-10-15",
    author: "Lena Brandt",
    // In "Process" too, so the category has two pages (P8.8).
    category: "Process",
    tags: [],
    excerpt: "",
    body: "Same street, bigger windows.",
    status: "published",
  },
  {
    id: "post_draft",
    slug: "christmas-hours",
    title: "Christmas hours (draft)",
    date: "2026-12-01",
    author: "Sam Ito",
    // "News" has only this draft, so it has no page (P8.8).
    category: "News",
    tags: [],
    excerpt: "",
    body: "Not yet.",
    status: "draft",
  },
];

/** The `variants` spec: studio's media and forms, the small fixture's tokens. */
export function loadVariants(): SiteSpec {
  const studio = read("valid-studio");
  const small = read("valid-small");
  const spec: SiteSpec = {
    ...studio,
    design: { ...studio.design, tokens: small.design.tokens },
    pages: variantSections().map(([slug, s]) => ({
      id: `page_${slug.replaceAll("-", "_")}`,
      slug,
      title: slug,
      sections: [{ ...s, id: `sec_${slug.replaceAll("-", "_")}` }],
    })),
    navigation: { header: [], footer: studio.navigation.footer },
    redirects: [],
    blog: {
      posts: VARIANT_POSTS,
      // One post per page (P8.4b), so the list has a second page and a menu.
      settings: { postsPerPage: 1, categories: ["Process", "News"] },
    },
  };
  // The first page doubles as `home` for the `page` links in the buttons above.
  const first = spec.pages[0];
  if (first) first.id = "page_home";
  return siteSpecSchema.parse(spec);
}
