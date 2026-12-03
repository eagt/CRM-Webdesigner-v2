import { describe, expect, it } from "vitest";
import {
  clipExtract,
  DEFAULT_MAX_PAGES,
  EXTRACT_LIMITS,
  siteExtractSchema,
  type SiteExtract,
} from "@/scrape";
import { bakerySite } from "../ai/scrape-helpers";

// P7.10: what the scraper extracted goes to the browser for the confirm step
// and comes back with the person's choice. On the way back it is user input,
// so it is checked with a strict schema with limits before the AI sees it.

const bakery = (): SiteExtract => bakerySite();

/** A copy of the extract with one change, as a tampered request would send it. */
function changed(change: (site: Record<string, unknown>) => void): unknown {
  const copy = JSON.parse(JSON.stringify(bakery())) as Record<string, unknown>;
  change(copy);
  return copy;
}

describe("siteExtractSchema", () => {
  it("accepts what the real extraction gives, unchanged", () => {
    const site = bakery();
    // Through JSON, as the browser sends it back.
    const parsed = siteExtractSchema.parse(JSON.parse(JSON.stringify(site)));
    expect(parsed).toEqual(site);
  });

  it("accepts a theme colour and a site with no logo", () => {
    const site = { ...bakery(), logo: null };
    site.colours = { ...site.colours, themeColor: "#1d4ed8" };
    expect(siteExtractSchema.parse(site)).toEqual(site);
  });

  it("refuses a key the extraction never makes", () => {
    expect(
      siteExtractSchema.safeParse(changed((s) => (s.extra = 1))).success,
    ).toBe(false);
    expect(
      siteExtractSchema.safeParse(
        changed((s) => {
          (s.pages as Record<string, unknown>[])[0]!.html = "<p>x</p>";
        }),
      ).success,
    ).toBe(false);
  });

  it("refuses a site with no page, or more pages than a crawl reads", () => {
    expect(
      siteExtractSchema.safeParse(changed((s) => (s.pages = []))).success,
    ).toBe(false);
    const many = changed((s) => {
      const first = (s.pages as unknown[])[0];
      s.pages = Array.from({ length: DEFAULT_MAX_PAGES + 1 }, () => first);
    });
    expect(siteExtractSchema.safeParse(many).success).toBe(false);
  });

  it("refuses a page or picture address that is not http(s)", () => {
    expect(
      siteExtractSchema.safeParse(
        changed((s) => {
          (s.pages as { url: string }[])[0]!.url = "file:///etc/passwd";
        }),
      ).success,
    ).toBe(false);
    expect(
      siteExtractSchema.safeParse(
        changed((s) => (s.logo = { src: "javascript:alert(1)", alt: "" })),
      ).success,
    ).toBe(false);
  });

  it("refuses a colour that is not a 6-digit hex code", () => {
    expect(
      siteExtractSchema.safeParse(
        changed((s) => {
          (s.colours as { background: unknown[] }).background = [
            { hex: "red", count: 1 },
          ];
        }),
      ).success,
    ).toBe(false);
  });

  it("refuses text longer than the limits", () => {
    const long = "a".repeat(EXTRACT_LIMITS.text + 1);
    expect(
      siteExtractSchema.safeParse(
        changed((s) => {
          (s.pages as { title: string }[])[0]!.title = long;
        }),
      ).success,
    ).toBe(false);
  });
});

describe("clipExtract", () => {
  it("leaves an extract within the limits as it is", () => {
    const site = bakery();
    expect(clipExtract(site)).toEqual(site);
  });

  it("cuts what a real page can hold beyond the limits, so the result always passes the schema", () => {
    const site = bakery();
    const page = site.pages[0]!;
    const block = page.blocks[0]!;
    const long = "word ".repeat(EXTRACT_LIMITS.text);
    block.paragraphs = [long, ...Array.from({ length: 600 }, () => "p")];
    block.heading = long;
    block.images = [
      { src: `https://fennel.example/${"a".repeat(3000)}.png`, alt: "x" },
      { src: "https://fennel.example/ok.png", alt: long },
    ];
    block.links = [
      { label: "x", href: `https://x.example/${"a".repeat(3000)}` },
    ];
    page.language = "x".repeat(100);
    site.fonts = [{ family: "F".repeat(300), count: 1, googleFonts: false }];
    site.navigation = Array.from({ length: 600 }, (_, i) => ({
      label: `L${i}`,
      href: `https://fennel.example/${i}`,
    }));
    expect(siteExtractSchema.safeParse(site).success).toBe(false);

    const clipped = clipExtract(site);
    expect(siteExtractSchema.safeParse(clipped).success).toBe(true);
    const cut = clipped.pages[0]!.blocks[0]!;
    expect(cut.paragraphs[0]).toBe(long.slice(0, EXTRACT_LIMITS.text));
    expect(cut.paragraphs).toHaveLength(EXTRACT_LIMITS.items);
    // An address cannot be cut: a picture or link with one too long is left out.
    expect(cut.images.map((i) => i.src)).toEqual([
      "https://fennel.example/ok.png",
    ]);
    expect(cut.links).toEqual([]);
    expect(clipped.navigation).toHaveLength(EXTRACT_LIMITS.items);
  });
});
