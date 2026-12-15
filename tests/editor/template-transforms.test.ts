import { describe, expect, it } from "vitest";
import {
  planTemplateSwitch,
  replacedByHand,
  switchTemplate,
} from "@/editor/template-transforms";
import { setRadius, addDarkTheme, setColor } from "@/editor/token-transforms";
import { moveSection } from "@/editor/transforms";
import {
  CUSTOM_TEMPLATE_ID,
  findTemplate,
  siteSpecSchema,
  TEMPLATES,
  templateTokens,
  type SiteSpec,
} from "@/spec";
import { editedSpec, fixtureSpec } from "../renderer/helpers";

// P10.2: switching template keeps all content and changes tokens, variants and
// `design.template` only. A colour or font the person chose stays unless they
// ask for the template's; a token edited by hand is named before it is replaced.

const essential = findTemplate("essential")!;
const heritage = findTemplate("heritage")!;
const studio = findTemplate("studio")!;

/** A restaurant site that follows `template` exactly (tokens and variants as built). */
function followingSite(templateId: string): SiteSpec {
  const template = findTemplate(templateId)!;
  const base = fixtureSpec("valid-restaurant");
  const spec = structuredClone(base);
  spec.design.template = template.id;
  spec.design.tokens = templateTokens(template);
  for (const page of spec.pages) {
    for (const section of page.sections) {
      const variant =
        template.variants[section.type as keyof typeof template.variants];
      if (variant) section.variant = variant;
    }
  }
  return siteSpecSchema.parse(spec);
}

const ok = (result: ReturnType<typeof switchTemplate>): SiteSpec => {
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.spec;
};

/** Everything the switch must not touch: the spec without `design` and without variants. */
function untouched(spec: SiteSpec) {
  const copy = structuredClone(spec) as Record<string, unknown>;
  delete copy.design;
  for (const page of (copy.pages as SiteSpec["pages"]) ?? []) {
    for (const section of page.sections) {
      (section as { variant?: string }).variant = "";
    }
  }
  return copy;
}

describe("switchTemplate keeps the content", () => {
  it("changes nothing but the design and the variants", () => {
    const withStyles = structuredClone(followingSite("essential"));
    const about = withStyles.pages[0]!.sections.find(
      (s) => s.id === "sec_story",
    )!;
    about.textStyles = { heading: [{ start: 0, end: 3, bold: true }] };
    about.textBoxes = { heading: { width: 60 } };
    const before = siteSpecSchema.parse(withStyles);
    const after = ok(switchTemplate(before, "heritage"));
    expect(untouched(after)).toEqual(untouched(before));
    const storyAfter = after.pages[0]!.sections.find(
      (s) => s.id === "sec_story",
    )!;
    expect(storyAfter.textStyles).toEqual(about.textStyles);
    expect(storyAfter.textBoxes).toEqual(about.textBoxes);
  });

  it("keeps the order a person chose, and does not apply the template's order", () => {
    const start = followingSite("essential");
    const home = start.pages[0]!;
    const moved = moveSection(start, home.id, home.sections[2]!.id, 0);
    if (!moved.ok) throw new Error(moved.reason);
    const order = (spec: SiteSpec) =>
      spec.pages.map((page) => page.sections.map((s) => s.id));
    const after = ok(switchTemplate(moved.spec, "studio"));
    expect(order(after)).toEqual(order(moved.spec));
  });

  it("keeps the media library and what each section uses", () => {
    const before = followingSite("essential");
    const after = ok(switchTemplate(before, "friendly"));
    expect(after.mediaLibrary).toEqual(before.mediaLibrary);
    expect(after.pages.flatMap((p) => p.sections.map((s) => s.media))).toEqual(
      before.pages.flatMap((p) => p.sections.map((s) => s.media)),
    );
  });

  it("does not change the spec it was given", () => {
    const before = followingSite("essential");
    const copy = structuredClone(before);
    switchTemplate(before, "studio");
    expect(before).toEqual(copy);
  });
});

describe("switchTemplate changes tokens, variants and the template id", () => {
  it("sets design.template and the template's variant for each type it knows", () => {
    const after = ok(switchTemplate(followingSite("essential"), "heritage"));
    expect(after.design.template).toBe("heritage");
    for (const section of after.pages.flatMap((p) => p.sections)) {
      const want =
        heritage.variants[section.type as keyof typeof heritage.variants];
      if (want) expect(section.variant).toBe(want);
    }
  });

  it("leaves a section type the template has no variant for as it was", () => {
    const before = editedSpec("valid-restaurant", (raw) => {
      (raw.design as { template: string }).template = "essential";
    });
    const types = new Set(
      before.pages.flatMap((p) => p.sections.map((s) => s.type)),
    );
    const known = new Set(Object.keys(heritage.variants));
    const after = ok(switchTemplate(before, "heritage"));
    const variantsOf = (spec: SiteSpec) =>
      spec.pages.flatMap((p) =>
        p.sections.filter((s) => !known.has(s.type)).map((s) => s.variant),
      );
    expect(variantsOf(after)).toEqual(variantsOf(before));
    expect(types.size).toBeGreaterThan(0);
  });

  it("takes the template's type scale, spacing, radius, shadows, buttons and motion", () => {
    const after = ok(switchTemplate(followingSite("essential"), "studio"));
    const tokens = after.design.tokens;
    expect(tokens.typeScale).toEqual(studio.tokens.typeScale);
    expect(tokens.spacing).toEqual(studio.tokens.spacing);
    expect(tokens.radius).toBe(studio.tokens.radius);
    expect(tokens.shadows).toBe(studio.tokens.shadows);
    expect(tokens.buttonStyle).toBe(studio.tokens.buttonStyle);
    expect(tokens.motion).toBe(studio.tokens.motion);
  });

  it("gives a site that followed a template the next template's colours and fonts", () => {
    const after = ok(switchTemplate(followingSite("essential"), "heritage"));
    expect(after.design.tokens).toEqual(templateTokens(heritage));
  });

  it("goes there and back to the same tokens when nothing was chosen", () => {
    const start = followingSite("essential");
    const back = ok(
      switchTemplate(ok(switchTemplate(start, "heritage")), "essential"),
    );
    expect(back.design).toEqual(start.design);
    expect(back).toEqual(start);
  });

  it("accepts every template from every template", () => {
    for (const from of TEMPLATES) {
      for (const to of TEMPLATES) {
        const result = switchTemplate(followingSite(from.id), to.id);
        if (from.id === to.id) {
          expect(result).toEqual({ ok: false, reason: "unchanged" });
        } else {
          expect(ok(result).design.template).toBe(to.id);
        }
      }
    }
  });

  it("is idempotent: the same switch twice is the same site, the second is unchanged", () => {
    const once = ok(switchTemplate(followingSite("essential"), "quiet"));
    expect(switchTemplate(once, "quiet")).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });

  it("refuses a template it does not know, and custom", () => {
    const spec = followingSite("essential");
    expect(switchTemplate(spec, "nope")).toEqual({
      ok: false,
      reason: "unknown-template",
    });
    expect(switchTemplate(spec, CUSTOM_TEMPLATE_ID)).toEqual({
      ok: false,
      reason: "unknown-template",
    });
  });
});

describe("a colour or font the person chose", () => {
  const chosen = (): SiteSpec => {
    const spec = followingSite("essential");
    const colour = setColor(spec, "primary", "#7c3aed");
    if (!colour.ok) throw new Error(colour.reason);
    // The brand's font, as the questionnaire sets it.
    const withFont = structuredClone(colour.spec);
    withFont.design.template = "essential";
    withFont.design.tokens.fonts.heading = {
      family: "Poppins",
      source: "google",
    };
    return siteSpecSchema.parse(withFont);
  };

  it("is told apart from a template's own colours and fonts", () => {
    expect(planTemplateSwitch(followingSite("essential"))).toMatchObject({
      colours: "follow",
      fonts: "follow",
      edited: [],
    });
    expect(planTemplateSwitch(chosen())).toMatchObject({
      colours: "own",
      fonts: "own",
    });
  });

  it("stays by default: colours and fonts are the person's, the shape is the template's", () => {
    const before = chosen();
    const after = ok(switchTemplate(before, "heritage"));
    expect(after.design.template).toBe("heritage");
    expect(after.design.tokens.colors).toEqual(before.design.tokens.colors);
    expect(after.design.tokens.fonts).toEqual(before.design.tokens.fonts);
    expect(after.design.tokens.radius).toBe(heritage.tokens.radius);
    expect(after.design.tokens.typeScale).toEqual(heritage.tokens.typeScale);
  });

  it("is replaced by the template's when asked", () => {
    const after = ok(
      switchTemplate(chosen(), "heritage", {
        keepColours: false,
        keepFonts: false,
      }),
    );
    expect(after.design.tokens.colors).toEqual(heritage.tokens.colors);
    expect(after.design.tokens.fonts).toEqual(heritage.tokens.fonts);
  });

  it("can keep the colours and take the fonts, or the other way round", () => {
    const before = chosen();
    const fonts = ok(switchTemplate(before, "heritage", { keepFonts: false }));
    expect(fonts.design.tokens.colors).toEqual(before.design.tokens.colors);
    expect(fonts.design.tokens.fonts).toEqual(heritage.tokens.fonts);
    const colours = ok(
      switchTemplate(before, "heritage", { keepColours: false }),
    );
    expect(colours.design.tokens.colors).toEqual(heritage.tokens.colors);
    expect(colours.design.tokens.fonts).toEqual(before.design.tokens.fonts);
  });

  it("is idempotent when kept", () => {
    const once = ok(switchTemplate(chosen(), "heritage"));
    expect(switchTemplate(once, "heritage")).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });
});

describe("the dark palette", () => {
  const withDark = (): SiteSpec => {
    const spec = followingSite("essential");
    const added = addDarkTheme(spec);
    if (!added.ok) throw new Error(added.reason);
    return siteSpecSchema.parse({
      ...added.spec,
      design: { ...added.spec.design, template: "essential" },
    });
  };

  it("is made again from the new primary when the colours follow the template", () => {
    const after = ok(switchTemplate(withDark(), "heritage"));
    expect(after.design.tokens.colors).toEqual(heritage.tokens.colors);
    expect(after.design.tokens.darkColors).toBeDefined();
    expect(after.design.tokens.darkColors).not.toEqual(
      withDark().design.tokens.darkColors,
    );
  });

  it("stays when the person's colours stay", () => {
    const own = setColor(withDark(), "primary", "#7c3aed");
    if (!own.ok) throw new Error(own.reason);
    const before = siteSpecSchema.parse({
      ...own.spec,
      design: { ...own.spec.design, template: "essential" },
    });
    const after = ok(switchTemplate(before, "heritage"));
    expect(after.design.tokens.darkColors).toEqual(
      before.design.tokens.darkColors,
    );
  });

  it("does not appear on a site that had none", () => {
    const after = ok(switchTemplate(followingSite("essential"), "heritage"));
    expect(after.design.tokens.darkColors).toBeUndefined();
  });
});

describe("tokens edited by hand", () => {
  const handEdited = (): SiteSpec => {
    const result = setRadius(followingSite("essential"), "none");
    if (!result.ok) throw new Error(result.reason);
    // setRadius marks the site custom; name the template it came from again.
    return result.spec;
  };

  it("a hand edit leaves the site custom, so nothing can be told apart", () => {
    const plan = planTemplateSwitch(handEdited());
    expect(plan.unknownBase).toBe(true);
  });

  it("names what a switch would replace, and nothing when nothing was edited", () => {
    expect(replacedByHand(followingSite("essential"), "heritage")).toEqual([]);
    const spec = handEdited();
    expect(replacedByHand(spec, "heritage")).toContain("radius");
  });

  it("does not name a part that is already what the template has", () => {
    // essential has radius "lg"; the site was set to "none", and studio also has "none".
    expect(replacedByHand(handEdited(), "studio")).not.toContain("radius");
  });

  it("names the colours and fonts only when the person asks to replace them", () => {
    const own = setColor(followingSite("essential"), "primary", "#7c3aed");
    if (!own.ok) throw new Error(own.reason);
    expect(replacedByHand(own.spec, "heritage")).not.toContain("colours");
    expect(
      replacedByHand(own.spec, "heritage", { keepColours: false }),
    ).toContain("colours");
  });

  it("a known template whose tokens were left alone needs no confirmation", () => {
    const plan = planTemplateSwitch(followingSite("heritage"));
    expect(plan).toEqual({
      colours: "follow",
      fonts: "follow",
      edited: [],
      unknownBase: false,
    });
  });

  it("goes from custom to a template", () => {
    const after = ok(switchTemplate(handEdited(), "heritage"));
    expect(after.design.template).toBe("heritage");
    expect(after.design.tokens.radius).toBe(heritage.tokens.radius);
  });

  it("goes from a template id this code does not know to a template", () => {
    const before = fixtureSpec("valid-restaurant");
    expect(before.design.template).toBe("warm-classic");
    const after = ok(switchTemplate(before, "essential"));
    expect(after.design.template).toBe("essential");
    expect(after.design.tokens.shadows).toBe(essential.tokens.shadows);
    // The restaurant's own colours and fonts are taken to be the person's.
    expect(after.design.tokens.colors).toEqual(before.design.tokens.colors);
  });
});
