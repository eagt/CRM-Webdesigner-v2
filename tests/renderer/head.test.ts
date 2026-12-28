import { describe, expect, it } from "vitest";
import { applyTitleTemplate, pageHead } from "@/renderer";
import { googleFontsCssUrl } from "@/spec";
import { at, editedSpec, fixtureSpec } from "./helpers";

const small = fixtureSpec("valid-small");
const home = small.pages[0];

describe("applyTitleTemplate", () => {
  it("replaces every %s", () => {
    expect(applyTitleTemplate("%s | Acme", "Home")).toBe("Home | Acme");
    expect(applyTitleTemplate("%s - %s", "A")).toBe("A - A");
  });
  it("uses a template with no %s as it is", () => {
    expect(applyTitleTemplate("Acme", "Home")).toBe("Acme");
  });
  it("does not read $ in a title as a replacement pattern", () => {
    expect(applyTitleTemplate("%s | Acme", "Save $& more $1")).toBe(
      "Save $& more $1 | Acme",
    );
  });
});

describe("pageHead", () => {
  it("takes lang, site name, title (template applied) and description from the spec", () => {
    const head = pageHead(small, home);
    expect(head.lang).toBe("en-GB");
    expect(head.siteName).toBe("Acme Bakery");
    expect(head.title).toBe("Home | Acme Bakery");
    expect(head.description).toBe(
      "Fresh bread and pastries baked every morning.",
    );
    expect(head.noIndex).toBe(false);
  });

  it("lets a page override the title, description and indexing", () => {
    const spec = editedSpec("valid-small", (raw) => {
      at(raw, "pages", 0).seo = {
        title: "Fresh today",
        description: "Only on this page",
        noIndex: true,
      };
    });
    const head = pageHead(spec, spec.pages[0]);
    expect(head.title).toBe("Fresh today | Acme Bakery");
    expect(head.description).toBe("Only on this page");
    expect(head.noIndex).toBe(true);
  });

  it("uses the site's og image, from the media library, with its alt text", () => {
    const head = pageHead(small, home);
    const hero = small.mediaLibrary.find((m) => m.id === "media_hero");
    expect(hero?.kind).toBe("image");
    expect(head.ogImage).toEqual({
      url: hero?.kind === "image" ? hero.url : "",
      alt: hero?.kind === "image" ? hero.alt : "",
    });
  });

  it("lets a page pick its own og image, and has none when the site has none", () => {
    const own = editedSpec("valid-small", (raw) => {
      (raw.mediaLibrary as unknown[]).push({
        id: "media_own",
        kind: "image",
        url: "https://img.example/own.jpg",
        alt: "Own",
        width: 10,
        height: 10,
      });
      at(raw, "pages", 0).seo = { ogImage: "media_own" };
    });
    expect(pageHead(own, own.pages[0]).ogImage).toEqual({
      url: "https://img.example/own.jpg",
      alt: "Own",
    });

    const none = editedSpec("valid-small", (raw) => {
      delete at(raw, "meta", "seo").ogImage;
    });
    expect(pageHead(none, none.pages[0]).ogImage).toBeNull();
  });

  it("writes a path og image as a full address when the site has a domain, and keeps it otherwise", () => {
    const edit = (domain?: string) =>
      editedSpec("valid-small", (raw) => {
        const hero = (raw.mediaLibrary as Record<string, unknown>[]).find(
          (m) => m.id === "media_hero",
        )!;
        hero.url = "/media/hero.jpg";
        if (domain) at(raw, "meta").domain = domain;
      });
    const withDomain = edit("acme-bakery.example");
    expect(pageHead(withDomain, withDomain.pages[0]).ogImage?.url).toBe(
      "https://acme-bakery.example/media/hero.jpg",
    );
    const without = edit();
    expect(pageHead(without, without.pages[0]).ogImage?.url).toBe(
      "/media/hero.jpg",
    );
  });

  it("has a canonical address only when the site has a domain or is given an address (P11.4)", () => {
    expect(pageHead(small, home).canonical).toBeNull();
    const withDomain = editedSpec("valid-studio", (raw) => {
      at(raw, "meta").domain = "acme-bakery.example";
    });
    const about = withDomain.pages.find((p) => p.slug !== "")!;
    expect(pageHead(withDomain, withDomain.pages[0]).canonical).toBe(
      "https://acme-bakery.example/",
    );
    expect(pageHead(withDomain, about).canonical).toBe(
      `https://acme-bakery.example/${about.slug}/`,
    );
  });

  it("builds the canonical address from siteUrl, without a trailing slash, and it wins over the domain", () => {
    const withDomain = editedSpec("valid-studio", (raw) => {
      at(raw, "meta").domain = "acme-bakery.example";
    });
    const about = withDomain.pages.find((p) => p.slug !== "")!;
    const siteUrl = "https://app.example/live/abc";
    expect(
      pageHead(withDomain, withDomain.pages[0], { siteUrl }).canonical,
    ).toBe(siteUrl);
    expect(pageHead(withDomain, about, { siteUrl }).canonical).toBe(
      `${siteUrl}/${about.slug}`,
    );
  });

  it("writes a path og image under the origin of siteUrl", () => {
    const spec = editedSpec("valid-small", (raw) => {
      const hero = (raw.mediaLibrary as Record<string, unknown>[]).find(
        (m) => m.id === "media_hero",
      )!;
      hero.url = "/media/hero.jpg";
    });
    expect(
      pageHead(spec, spec.pages[0], { siteUrl: "https://app.example/live/abc" })
        .ogImage?.url,
    ).toBe("https://app.example/media/hero.jpg");
  });

  it("has no favicon unless the site sets one", () => {
    expect(pageHead(small, home).favicon).toBeNull();
    const studio = fixtureSpec("valid-studio");
    expect(pageHead(studio, studio.pages[0]).favicon).toBe(
      "https://assets.studio-north.example/icon.png",
    );
  });
});

describe("pageHead, fonts", () => {
  it("has the Google CSS address for curated fonts", () => {
    const head = pageHead(small, home);
    expect(head.fontsHref).toBe(googleFontsCssUrl(small.design.tokens.fonts));
    expect(head.fontsHref).toContain("https://fonts.googleapis.com/css2?");
    expect(head.uncuratedFonts).toEqual([]);
  });

  it("has no address for the export (it self-hosts the fonts)", () => {
    const head = pageHead(small, home, { fonts: "none" });
    expect(head.fontsHref).toBeNull();
    expect(head.uncuratedFonts).toEqual([]);
  });

  it("has no address, and names the family, for a Google font outside the curated list", () => {
    const spec = editedSpec("valid-small", (raw) => {
      at(raw, "design", "tokens", "fonts", "heading").family = "Zzyzx Display";
    });
    // Would throw if the address were built from the unlisted name.
    const head = pageHead(spec, spec.pages[0]);
    expect(head.fontsHref).toBeNull();
    expect(head.uncuratedFonts).toEqual(["Zzyzx Display"]);
  });

  it("has no address for uploaded fonts", () => {
    const restaurant = fixtureSpec("valid-restaurant");
    const head = pageHead(restaurant, restaurant.pages[0]);
    expect(head.fontsHref).toContain("Cormorant+Garamond");
    expect(head.fontsHref).not.toContain("Lumi");
  });
});
