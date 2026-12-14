import { describe, expect, it } from "vitest";
import { implementedSectionTypes } from "@/sections";
import {
  brandColors,
  brandToTokens,
  checkContrast,
  createDefaultTokens,
  CUSTOM_TEMPLATE_ID,
  DEFAULT_TEMPLATE,
  findTemplate,
  FONT_MOODS,
  googleFontsCssUrl,
  isCuratedFamily,
  migrateSpec,
  orderSections,
  PAGE_OPTIONS,
  questionnaireAnswersSchema,
  sectionVariants,
  siteSpecSchema,
  starterSpec,
  TEMPLATES,
  templateTokens,
  tokensSchema,
  TYPE_SCALE_RATIOS,
  type SectionType,
  type SiteTemplate,
} from "@/spec";
import { tokensToCss } from "@/renderer";
import bakery from "../fixtures/questionnaire/bakery.json";
import minimal from "../fixtures/questionnaire/minimal.json";
import { deepFreeze } from "./helpers";

// P3.5: the first template (tokens, variants, section order) as data.

const answers = (value: unknown) => questionnaireAnswersSchema.parse(value);
const input = {
  siteId: "pending",
  now: "2026-11-27T10:00:00.000Z",
  updatedBy: "user_1",
};

/** A second template, to prove that the code reads the template it is given. */
const other: SiteTemplate = deepFreeze({
  id: "other",
  name: "Other",
  description: "A test-only template that differs from the first everywhere.",
  tokens: {
    ...createDefaultTokens(),
    radius: "none",
    shadows: "none",
    buttonStyle: "outline",
    motion: "none",
    fonts: {
      heading: { family: "Outfit", source: "google" },
      body: { family: "Work Sans", source: "google" },
    },
    colors: {
      ...createDefaultTokens().colors,
      primary: "#7c2d12",
      background: "#fffbf5",
    },
  },
  variants: {
    hero: "background",
    about: "image-left",
    services: "list",
    features: "alternating",
    team: "list",
    testimonials: "single",
    pricing: "table",
    gallery: "masonry",
    faq: "list",
    cta: "card",
    contact: "stacked",
    footer: "columns",
  },
  sectionOrder: {
    home: ["hero", "contact", "about", "services"],
    about: ["about"],
    services: ["services"],
    contact: ["contact"],
  },
});

describe.each(TEMPLATES.map((template) => [template.id, template] as const))(
  "template %s as data",
  (_id, template) => {
    it("has a stable id, a name and a description", () => {
      expect(template.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(template.id).not.toBe(CUSTOM_TEMPLATE_ID);
      expect(template.name.trim()).not.toBe("");
      expect(template.description.trim()).not.toBe("");
    });

    it("names, for every section type it sets, a variant the schema allows", () => {
      for (const [type, variant] of Object.entries(template.variants)) {
        expect(
          (sectionVariants as Record<string, readonly string[]>)[type],
          type,
        ).toContain(variant);
      }
    });

    it("sets a variant for every section type that has a component and that the questionnaire path writes", () => {
      for (const type of ["hero", "about", "services", "contact", "footer"]) {
        expect(Object.keys(template.variants)).toContain(type);
      }
      for (const type of Object.keys(template.variants)) {
        expect(implementedSectionTypes as readonly string[]).toContain(type);
      }
    });

    it("has tokens that pass the schema, with every colour pair passing AA", () => {
      expect(tokensSchema.safeParse(template.tokens).success).toBe(true);
      expect(checkContrast(template.tokens.colors).findings).toEqual([]);
    });

    it("never pairs a large type ratio with fixed (non-fluid) sizes", () => {
      const { ratio, fluid } = template.tokens.typeScale;
      expect(TYPE_SCALE_RATIOS).toContain(ratio);
      expect(fluid || ratio <= 1.25).toBe(true);
    });

    it("uses only listed fonts, which the renderer can request from Google", () => {
      const { heading, body } = template.tokens.fonts;
      for (const font of [heading, body]) {
        expect(font.source).toBe("google");
        expect(isCuratedFamily(font.family)).toBe(true);
      }
      expect(googleFontsCssUrl(template.tokens.fonts)).not.toBeNull();
    });

    it("orders only section types the renderer draws, each once, and never the footer", () => {
      for (const page of PAGE_OPTIONS) {
        const order = template.sectionOrder[page];
        expect(order.length).toBeGreaterThan(0);
        expect(new Set(order).size).toBe(order.length);
        for (const type of order) {
          expect(implementedSectionTypes as readonly string[]).toContain(type);
          expect(type).not.toBe("footer");
        }
      }
    });

    it("lists every section a one-page site folds into home, hero first", () => {
      const home = template.sectionOrder.home;
      expect(home[0]).toBe("hero");
      expect([...home].sort()).toEqual(
        [
          "about",
          "contact",
          "cta",
          "custom",
          "faq",
          "features",
          "gallery",
          "hero",
          "pricing",
          "services",
          "team",
          "testimonials",
        ].sort(),
      );
    });

    it("gives each other kind of page its own section", () => {
      expect(template.sectionOrder.about).toEqual(["about"]);
      expect(template.sectionOrder.services).toEqual(["services"]);
      expect(template.sectionOrder.contact).toEqual(["contact"]);
    });

    it("is deeply frozen, so a shared template cannot be changed by accident", () => {
      expect(Object.isFrozen(template)).toBe(true);
      expect(Object.isFrozen(template.tokens)).toBe(true);
      expect(Object.isFrozen(template.tokens.colors.states)).toBe(true);
      expect(Object.isFrozen(template.variants)).toBe(true);
      expect(Object.isFrozen(template.sectionOrder.home)).toBe(true);
    });

    it("leaves a stylesheet with the template's own values", () => {
      const css = tokensToCss(template.tokens);
      expect(css).toContain(template.tokens.colors.primary);
      expect(css).toContain(template.tokens.fonts.heading.family);
    });
  },
);

describe("the list of templates", () => {
  // P10.1: four more templates, each a different look.
  it("ships essential and four more, in a fixed order", () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual([
      "essential",
      "heritage",
      "studio",
      "friendly",
      "quiet",
    ]);
  });

  it("gives every template its own tokens, so a picker shows five different looks", () => {
    const looks = TEMPLATES.map((t) =>
      JSON.stringify([
        t.tokens.colors.primary,
        t.tokens.fonts,
        t.tokens.radius,
        t.tokens.shadows,
        t.tokens.buttonStyle,
      ]),
    );
    expect(new Set(looks).size).toBe(TEMPLATES.length);
    const names = TEMPLATES.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("does not repeat the variant set of the first template", () => {
    for (const template of TEMPLATES.slice(1)) {
      expect(template.variants).not.toEqual(DEFAULT_TEMPLATE.variants);
    }
  });

  it("has unique ids, and the first is the default", () => {
    const ids = TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DEFAULT_TEMPLATE).toBe(TEMPLATES[0]);
    expect(DEFAULT_TEMPLATE.id).toBe("essential");
  });

  it("finds a template by id, and finds none for custom or an id it does not know", () => {
    expect(findTemplate("essential")).toBe(DEFAULT_TEMPLATE);
    expect(findTemplate(CUSTOM_TEMPLATE_ID)).toBeUndefined();
    expect(findTemplate("from-the-future")).toBeUndefined();
    expect(findTemplate("")).toBeUndefined();
  });

  it("is not the default tokens: a template owns the radius, the shadows and the type scale", () => {
    const defaults = createDefaultTokens();
    const tokens = DEFAULT_TEMPLATE.tokens;
    expect(tokens.radius).not.toBe(defaults.radius);
    expect(tokens.shadows).not.toBe(defaults.shadows);
    expect(tokens.typeScale).not.toEqual(defaults.typeScale);
  });

  it("hands out copies of the tokens that may be edited", () => {
    const a = templateTokens(DEFAULT_TEMPLATE);
    a.colors.primary = "#000000";
    a.radius = "none";
    expect(templateTokens(DEFAULT_TEMPLATE).colors.primary).toBe(
      DEFAULT_TEMPLATE.tokens.colors.primary,
    );
    expect(DEFAULT_TEMPLATE.tokens.radius).not.toBe("none");
  });
});

describe("orderSections", () => {
  const types: SectionType[] = ["contact", "about", "hero", "services"];

  it("puts sections in the template's order for the page", () => {
    expect(orderSections(DEFAULT_TEMPLATE, "home", types)).toEqual([
      "hero",
      "services",
      "about",
      "contact",
    ]);
    expect(orderSections(other, "home", types)).toEqual([
      "hero",
      "contact",
      "about",
      "services",
    ]);
  });

  it("keeps the given order for a type the template does not list for the page, after the listed ones", () => {
    expect(
      orderSections(DEFAULT_TEMPLATE, "about", ["services", "about", "hero"]),
    ).toEqual(["about", "services", "hero"]);
  });

  it("is stable, handles an empty list and does not change its input", () => {
    const frozen = Object.freeze(["services", "services"] as const);
    expect(orderSections(DEFAULT_TEMPLATE, "home", frozen)).toEqual([
      "services",
      "services",
    ]);
    expect(orderSections(DEFAULT_TEMPLATE, "home", [])).toEqual([]);
    const copy = [...types];
    orderSections(DEFAULT_TEMPLATE, "home", copy);
    expect(copy).toEqual(types);
  });
});

describe("the brand over a template", () => {
  const brand = (value: unknown) => answers(value).brand;

  it("takes the brand's colours and fonts, and everything else from the template", () => {
    const { tokens } = brandToTokens(brand(bakery), DEFAULT_TEMPLATE);
    const own = DEFAULT_TEMPLATE.tokens;
    expect(tokens.colors.primary).toBe("#b45309");
    expect(tokens.colors).not.toEqual(own.colors);
    expect(tokens.fonts.heading.family).toBe("Playfair Display");
    expect(tokens.fonts).not.toEqual(own.fonts);
    expect(tokens.typeScale).toEqual(own.typeScale);
    expect(tokens.spacing).toEqual(own.spacing);
    expect(tokens.radius).toBe(own.radius);
    expect(tokens.shadows).toBe(own.shadows);
    expect(tokens.buttonStyle).toBe(own.buttonStyle);
    expect(tokens.motion).toBe(own.motion);
    expect(tokensSchema.safeParse(tokens).success).toBe(true);
    expect(checkContrast(tokens.colors).findings).toEqual([]);
  });

  it("keeps the template's palette when no colour was given, and says nothing was adjusted", () => {
    const withoutColour = brand(minimal);
    expect(withoutColour.brandColor).toBeUndefined();
    const result = brandToTokens(withoutColour, DEFAULT_TEMPLATE);
    expect(result.tokens.colors).toEqual(DEFAULT_TEMPLATE.tokens.colors);
    expect(result.adjusted).toBeNull();
    expect(brandColors(undefined, DEFAULT_TEMPLATE)).toEqual({
      colors: DEFAULT_TEMPLATE.tokens.colors,
      adjusted: null,
    });
  });

  it("the brand's fonts win in every mood, even when the template names others", () => {
    for (const mood of FONT_MOODS) {
      const { tokens } = brandToTokens(
        { ...brand(minimal), fontMood: mood },
        other,
      );
      expect(tokens.fonts).not.toEqual(other.tokens.fonts);
      expect(isCuratedFamily(tokens.fonts.heading.family)).toBe(true);
    }
  });

  it("a colour too pale is adjusted, and the template still owns the rest", () => {
    const pale = { ...brand(bakery), brandColor: "#ffeb3b" };
    const result = brandToTokens(pale, other);
    expect(result.adjusted).not.toBeNull();
    expect(result.tokens.radius).toBe("none");
    expect(result.tokens.buttonStyle).toBe("outline");
    expect(checkContrast(result.tokens.colors).findings).toEqual([]);
  });

  it("without a template it is still the defaults with the brand (a site that follows none)", () => {
    const { tokens } = brandToTokens(brand(minimal));
    expect(tokens.colors).toEqual(createDefaultTokens().colors);
    expect(tokens.radius).toBe(createDefaultTokens().radius);
  });

  it("is deterministic, shares no state with the template and does not change it", () => {
    const a = brandToTokens(brand(bakery), DEFAULT_TEMPLATE);
    const b = brandToTokens(brand(bakery), DEFAULT_TEMPLATE);
    expect(a).toEqual(b);
    a.tokens.radius = "none";
    a.tokens.colors.states.error = "#000000";
    expect(b.tokens.radius).toBe(DEFAULT_TEMPLATE.tokens.radius);
    expect(DEFAULT_TEMPLATE.tokens.colors.states.error).not.toBe("#000000");
  });
});

describe("starterSpec with a template", () => {
  it("builds from the default template: its id, its tokens under the brand", () => {
    const spec = starterSpec(answers(bakery), input);
    expect(spec.design.template).toBe(DEFAULT_TEMPLATE.id);
    expect(spec.design.tokens).toEqual(
      brandToTokens(answers(bakery).brand, DEFAULT_TEMPLATE).tokens,
    );
    expect(spec.design.tokens.radius).toBe(DEFAULT_TEMPLATE.tokens.radius);
  });

  it("uses the template it is given, not a fixed one", () => {
    const spec = starterSpec(answers(minimal), { ...input, template: other });
    expect(spec.design.template).toBe("other");
    expect(spec.design.tokens.colors).toEqual(other.tokens.colors);
    expect(spec.design.tokens.buttonStyle).toBe("outline");
    expect(spec.design.tokens.fonts).not.toEqual(other.tokens.fonts);
  });

  it("with no brand colour the site gets the template's palette", () => {
    const spec = starterSpec(answers(minimal), input);
    expect(spec.design.tokens.colors).toEqual(DEFAULT_TEMPLATE.tokens.colors);
  });

  it("is a valid spec of the current version that survives the migration runner unchanged", () => {
    for (const value of [bakery, minimal]) {
      const spec = starterSpec(answers(value), input);
      expect(siteSpecSchema.safeParse(spec).success).toBe(true);
      expect(migrateSpec(structuredClone(spec))).toEqual(spec);
    }
  });

  it("is deterministic and shares no state with the template", () => {
    const a = starterSpec(answers(bakery), input);
    const b = starterSpec(answers(bakery), input);
    expect(a).toEqual(b);
    a.design.tokens.colors.states.error = "#000000";
    expect(b.design.tokens.colors.states.error).not.toBe("#000000");
    expect(DEFAULT_TEMPLATE.tokens.colors.states.error).not.toBe("#000000");
  });
});
