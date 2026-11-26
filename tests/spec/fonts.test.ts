import { describe, expect, it } from "vitest";
import {
  CURATED_FONTS,
  CURATED_FONT_LICENSE,
  DEFAULT_TOKENS,
  FONT_CATEGORIES,
  FONT_FALLBACKS,
  FONT_MOODS,
  FONT_PAIRINGS,
  FONT_ROLES,
  FONT_FAMILY_MAX_LENGTH,
  GOOGLE_FONTS_CSS_ENDPOINT,
  createDefaultTokens,
  curatedFontsByMood,
  findCuratedFont,
  fontFallbackStack,
  fontPairingsByMood,
  googleFontsCssUrl,
  isCuratedFamily,
  pairingToFonts,
  siteSpecSchema,
  tokensSchema,
  uncuratedGoogleFonts,
  type DesignTokens,
  type FontMood,
} from "@/spec";
import { validFixture, validFixtureNames } from "./fixtures";

// P2.5: the curated font list, moods, pairings, fallback stacks, request address.

const fonts = (
  heading: DesignTokens["fonts"]["heading"],
  body: DesignTokens["fonts"]["body"],
): DesignTokens["fonts"] => ({ heading, body });
const google = (family: string) => ({ family, source: "google" as const });
const upload = (family: string) => ({ family, source: "upload" as const });

describe("the list", () => {
  it("is not empty and every family passes the schema's family rule", () => {
    expect(CURATED_FONTS.length).toBeGreaterThanOrEqual(24);
    for (const f of CURATED_FONTS) {
      expect(f.family.length).toBeLessThanOrEqual(FONT_FAMILY_MAX_LENGTH);
      const t = createDefaultTokens();
      t.fonts.heading = google(f.family);
      t.fonts.body = google(f.family);
      const r = tokensSchema.safeParse(t);
      expect(r.success, f.family).toBe(true);
    }
  });

  it("has no duplicate family, ignoring case and spaces", () => {
    const keys = CURATED_FONTS.map((f) =>
      f.family.toLowerCase().replace(/\s+/g, ""),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("uses the canonical spelling: single spaces, no edge spaces", () => {
    for (const f of CURATED_FONTS) {
      expect(f.family).toBe(f.family.trim().replace(/\s+/g, " "));
    }
  });

  it("gives every family a category, at least one mood, at least one role and valid weights", () => {
    for (const f of CURATED_FONTS) {
      expect(FONT_CATEGORIES, f.family).toContain(f.category);
      expect(f.moods.length, f.family).toBeGreaterThan(0);
      expect(new Set(f.moods).size, f.family).toBe(f.moods.length);
      for (const m of f.moods) expect(FONT_MOODS).toContain(m);
      expect(f.roles.length, f.family).toBeGreaterThan(0);
      expect(new Set(f.roles).size, f.family).toBe(f.roles.length);
      for (const r of f.roles) expect(FONT_ROLES).toContain(r);
      expect([[400], [400, 700]], f.family).toContainEqual([...f.weights]);
    }
  });

  it("every mood has at least one heading family and one body family", () => {
    for (const mood of FONT_MOODS) {
      expect(curatedFontsByMood(mood, "heading").length, mood).toBeGreaterThan(
        0,
      );
      expect(curatedFontsByMood(mood, "body").length, mood).toBeGreaterThan(0);
    }
  });

  it("moods are exactly modern, classic, playful", () => {
    expect([...FONT_MOODS]).toEqual(["modern", "classic", "playful"]);
  });

  it("a family may have more than one mood, and is then listed under each", () => {
    const poppins = findCuratedFont("Poppins");
    expect(poppins?.moods).toEqual(["playful", "modern"]);
    expect(curatedFontsByMood("playful").map((f) => f.family)).toContain(
      "Poppins",
    );
    expect(curatedFontsByMood("modern").map((f) => f.family)).toContain(
      "Poppins",
    );
    expect(curatedFontsByMood("classic").map((f) => f.family)).not.toContain(
      "Poppins",
    );
  });

  it("every family is deeply frozen, and so is the list", () => {
    expect(Object.isFrozen(CURATED_FONTS)).toBe(true);
    for (const f of CURATED_FONTS) expect(Object.isFrozen(f)).toBe(true);
    expect(Object.isFrozen(FONT_PAIRINGS)).toBe(true);
    for (const p of FONT_PAIRINGS) expect(Object.isFrozen(p)).toBe(true);
  });

  it("states one licence for the whole list", () => {
    expect(CURATED_FONT_LICENSE).toBe("OFL-1.1");
  });
});

describe("lookup", () => {
  it("findCuratedFont ignores case and extra spaces and returns the canonical entry", () => {
    for (const typed of [
      "Playfair Display",
      "playfair display",
      "  PLAYFAIR   DISPLAY ",
    ]) {
      expect(findCuratedFont(typed)?.family).toBe("Playfair Display");
    }
    expect(findCuratedFont("Comic Sans")).toBeUndefined();
    expect(findCuratedFont("")).toBeUndefined();
    expect(findCuratedFont('Inter"; }')).toBeUndefined();
  });

  it("isCuratedFamily is exact (same case, no trimming)", () => {
    expect(isCuratedFamily("Inter")).toBe(true);
    expect(isCuratedFamily("inter")).toBe(false);
    expect(isCuratedFamily(" Inter")).toBe(false);
    expect(isCuratedFamily("constructor")).toBe(false);
    expect(isCuratedFamily("__proto__")).toBe(false);
  });

  it("curatedFontsByMood keeps list order and filters by role", () => {
    const modern = curatedFontsByMood("modern");
    const order = CURATED_FONTS.filter((f) => f.moods.includes("modern"));
    expect(modern).toEqual(order);
    for (const f of curatedFontsByMood("classic", "heading")) {
      expect(f.roles).toContain("heading");
      expect(f.moods).toContain("classic");
    }
  });
});

describe("pairings", () => {
  it("every mood has at least one pairing", () => {
    for (const mood of FONT_MOODS) {
      expect(fontPairingsByMood(mood).length, mood).toBeGreaterThanOrEqual(3);
    }
  });

  it("has unique, stable-looking ids", () => {
    const ids = FONT_PAIRINGS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)+$/);
    expect(ids).toContain("modern-inter-inter");
  });

  it("has no repeated heading and body combination", () => {
    const keys = FONT_PAIRINGS.map((p) => `${p.heading}|${p.body}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("every pairing names families that exist in the list", () => {
    for (const p of FONT_PAIRINGS) {
      expect(isCuratedFamily(p.heading), p.id).toBe(true);
      expect(isCuratedFamily(p.body), p.id).toBe(true);
    }
  });

  it("the heading works as a heading, the body as text, and both carry the pairing's mood", () => {
    for (const p of FONT_PAIRINGS) {
      const heading = findCuratedFont(p.heading)!;
      const body = findCuratedFont(p.body)!;
      expect(heading.roles, p.id).toContain("heading");
      expect(body.roles, p.id).toContain("body");
      expect(heading.moods, p.id).toContain(p.mood);
      expect(body.moods, p.id).toContain(p.mood);
    }
  });

  it("fontPairingsByMood keeps list order and only that mood", () => {
    for (const mood of FONT_MOODS) {
      expect(fontPairingsByMood(mood)).toEqual(
        FONT_PAIRINGS.filter((p) => p.mood === mood),
      );
    }
  });

  it("pairingToFonts gives a valid fonts block for every pairing, and does not share objects", () => {
    for (const p of FONT_PAIRINGS) {
      const t = createDefaultTokens();
      t.fonts = pairingToFonts(p);
      expect(tokensSchema.safeParse(t).success, p.id).toBe(true);
      expect(t.fonts.heading).toEqual({ family: p.heading, source: "google" });
      expect(t.fonts.body).toEqual({ family: p.body, source: "google" });
    }
    const a = pairingToFonts(FONT_PAIRINGS[0]);
    const b = pairingToFonts(FONT_PAIRINGS[0]);
    expect(a.heading).not.toBe(b.heading);
  });

  it("every default pairing request address is built without throwing", () => {
    for (const p of FONT_PAIRINGS) {
      expect(googleFontsCssUrl(pairingToFonts(p)), p.id).toMatch(
        /^https:\/\/fonts\.googleapis\.com\/css2\?family=/,
      );
    }
  });
});

describe("fallback stacks", () => {
  it("a listed sans family gets the system UI stack, a listed serif the Georgia stack", () => {
    expect(fontFallbackStack(google("Inter"))).toBe("system-ui, sans-serif");
    expect(fontFallbackStack(google("Playfair Display"))).toBe(
      'Georgia, "Times New Roman", serif',
    );
  });

  it("every listed family maps to the stack of its category", () => {
    for (const f of CURATED_FONTS) {
      expect(fontFallbackStack(google(f.family)), f.family).toBe(
        FONT_FALLBACKS[f.category],
      );
    }
  });

  it("an upload, or an unlisted family, gets the sans stack", () => {
    expect(fontFallbackStack(upload("Lora"))).toBe("system-ui, sans-serif");
    expect(fontFallbackStack(google("Not Listed"))).toBe(
      "system-ui, sans-serif",
    );
    expect(fontFallbackStack(google("__proto__"))).toBe(
      "system-ui, sans-serif",
    );
  });

  it("the stacks are safe to write into a stylesheet", () => {
    for (const stack of Object.values(FONT_FALLBACKS)) {
      expect(stack).toMatch(/^[A-Za-z", -]+$/);
      expect(stack).not.toMatch(/[;{}()\\/<>]/);
      expect(stack.endsWith("sans-serif") || stack.endsWith("serif")).toBe(
        true,
      );
    }
  });
});

describe("the font request address", () => {
  const url = googleFontsCssUrl;

  it("pins the exact address for the default tokens (Inter twice, requested once)", () => {
    expect(url(DEFAULT_TOKENS.fonts)).toBe(
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap",
    );
  });

  it("pins a pairing: heading first, then body, spaces as +", () => {
    expect(
      url(fonts(google("Playfair Display"), google("Source Sans 3"))),
    ).toBe(
      "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&family=Source+Sans+3:wght@400;700&display=swap",
    );
  });

  it("a family without a bold asks for 400 only", () => {
    expect(
      url(fonts(google("DM Serif Display"), google("Libre Franklin"))),
    ).toBe(
      "https://fonts.googleapis.com/css2?family=DM+Serif+Display:wght@400&family=Libre+Franklin:wght@400;700&display=swap",
    );
  });

  it("an upload asks for nothing; a google font beside it is still requested", () => {
    expect(url(fonts(upload("Lumi Sans"), upload("Lumi Sans")))).toBeNull();
    expect(url(fonts(google("Lora"), upload("Lumi Sans")))).toBe(
      "https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap",
    );
    expect(url(fonts(upload("Lumi Sans"), google("Lora")))).toBe(
      "https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap",
    );
  });

  it("an upload named like a listed family is not requested from Google", () => {
    expect(url(fonts(upload("Inter"), upload("Lora")))).toBeNull();
  });

  it("is deterministic, and does not change its input", () => {
    const input = fonts(google("Fredoka"), google("Nunito"));
    const before = JSON.stringify(input);
    expect(url(input)).toBe(url(structuredClone(input)));
    expect(JSON.stringify(input)).toBe(before);
    expect(url(DEFAULT_TOKENS.fonts)).toBe(url(DEFAULT_TOKENS.fonts));
  });

  it("is built from the list's own spelling: only listed names, '+', ':', '@', ';', '&', '=' and digits", () => {
    for (const p of FONT_PAIRINGS) {
      const address = url(pairingToFonts(p))!;
      const query = address.slice(GOOGLE_FONTS_CSS_ENDPOINT.length + 1);
      expect(query, p.id).toMatch(/^[A-Za-z0-9+:@;&=]+$/);
      expect(address.startsWith(`${GOOGLE_FONTS_CSS_ENDPOINT}?`)).toBe(true);
      expect(query.endsWith("&display=swap")).toBe(true);
      // One family parameter per distinct family.
      const distinct = new Set([p.heading, p.body]).size;
      expect(query.match(/family=/g)).toHaveLength(distinct);
    }
  });

  it("every listed family can be requested alone, and each address names its own family", () => {
    for (const f of CURATED_FONTS) {
      const address = url(fonts(google(f.family), google(f.family)))!;
      expect(address, f.family).toContain(
        `family=${f.family.replace(/ /g, "+")}:wght@${f.weights.join(";")}`,
      );
    }
  });

  it("refuses a name outside the list with a RangeError", () => {
    for (const name of [
      "Comic Sans MS",
      "inter",
      "INTER",
      "Inter ",
      "Not Listed",
    ]) {
      expect(() => url(fonts(google(name), google("Inter")))).toThrow(
        RangeError,
      );
      expect(() => url(fonts(google("Inter"), google(name)))).toThrow(
        RangeError,
      );
    }
  });

  it("refuses hostile names, including ones the schema would also refuse", () => {
    const hostile = [
      'Inter"; } body { background: url(//evil.example)',
      "Inter&family=Evil",
      "Inter:wght@900",
      "Inter\n",
      "Inter/../../x",
      "<script>alert(1)</script>",
      "Inter%20Evil",
      "Inter?x=1#y",
      "__proto__",
      "constructor",
      "toString",
      "",
    ];
    for (const name of hostile) {
      expect(() => url(fonts(google(name), google("Inter"))), name).toThrow(
        RangeError,
      );
      expect(() => url(fonts(google("Inter"), google(name))), name).toThrow(
        RangeError,
      );
    }
  });

  it("uncuratedGoogleFonts lists unlisted google families once, in token order", () => {
    expect(uncuratedGoogleFonts(DEFAULT_TOKENS.fonts)).toEqual([]);
    expect(uncuratedGoogleFonts(fonts(google("Zed"), google("Zed")))).toEqual([
      "Zed",
    ]);
    expect(uncuratedGoogleFonts(fonts(google("Zed"), google("Yak")))).toEqual([
      "Zed",
      "Yak",
    ]);
    expect(uncuratedGoogleFonts(fonts(upload("Zed"), google("Inter")))).toEqual(
      [],
    );
  });

  it("whatever uncuratedGoogleFonts reports is exactly what the address refuses", () => {
    const cases = [
      fonts(google("Inter"), google("Lora")),
      fonts(google("Zed"), google("Lora")),
      fonts(upload("Zed"), google("Lora")),
      fonts(google("Lora"), google("Yak")),
    ];
    for (const c of cases) {
      const refused = uncuratedGoogleFonts(c).length > 0;
      let threw = false;
      try {
        url(c);
      } catch {
        threw = true;
      }
      expect(threw).toBe(refused);
    }
  });
});

describe("the rest of the project uses the list consistently", () => {
  it("DEFAULT_TOKENS' fonts are in the list, and its request address is clean", () => {
    expect(isCuratedFamily(DEFAULT_TOKENS.fonts.heading.family)).toBe(true);
    expect(isCuratedFamily(DEFAULT_TOKENS.fonts.body.family)).toBe(true);
    expect(uncuratedGoogleFonts(DEFAULT_TOKENS.fonts)).toEqual([]);
  });

  it("the default pairing of the modern mood is the default tokens' fonts", () => {
    expect(pairingToFonts(fontPairingsByMood("modern")[0])).toEqual(
      DEFAULT_TOKENS.fonts,
    );
  });

  it("every valid fixture's google fonts are in the list; the only other font is the upload", () => {
    const outside: string[] = [];
    for (const name of validFixtureNames()) {
      const spec = siteSpecSchema.parse(validFixture(name));
      for (const slot of [
        spec.design.tokens.fonts.heading,
        spec.design.tokens.fonts.body,
      ]) {
        if (slot.source === "google") {
          expect(isCuratedFamily(slot.family), `${name}: ${slot.family}`).toBe(
            true,
          );
        } else {
          outside.push(`${name}: ${slot.family}`);
        }
      }
    }
    // valid-restaurant uses an uploaded font ("Lumi Sans") on purpose, to cover
    // the `upload` source; it has no entry in the list by design.
    expect(outside).toEqual(["valid-restaurant: Lumi Sans"]);
  });

  it("the helpers do not mutate the list or the default tokens", () => {
    const before = JSON.stringify([
      CURATED_FONTS,
      FONT_PAIRINGS,
      DEFAULT_TOKENS,
    ]);
    for (const mood of FONT_MOODS as readonly FontMood[]) {
      curatedFontsByMood(mood).push(CURATED_FONTS[0]);
      fontPairingsByMood(mood).pop();
    }
    googleFontsCssUrl(DEFAULT_TOKENS.fonts);
    findCuratedFont("inter");
    expect(JSON.stringify([CURATED_FONTS, FONT_PAIRINGS, DEFAULT_TOKENS])).toBe(
      before,
    );
  });
});
