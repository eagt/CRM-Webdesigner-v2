import { describe, expect, it } from "vitest";
import { siteSpecSchema, type MediaItem } from "@/spec";
import {
  addNavLink,
  clearPageSeo,
  moveNavLink,
  relabelNavLink,
  removeNavLink,
  setNavTarget,
  setPageSeo,
  setSiteSeo,
} from "@/editor/seo-transforms";
import { fixtureSpec } from "../renderer/helpers";

// P4.9: pure edits of navigation and SEO. Every result is a valid spec, the
// input is never changed, and a refusal says why.

const spec = fixtureSpec("valid-studio");
const before = JSON.stringify(spec);
const home = spec.pages[0];
const services = spec.pages[1];
const video = spec.mediaLibrary.find((item) => item.kind === "video");
const image = spec.mediaLibrary.find(
  (item) => item.kind === "image" && item.id !== spec.meta.seo.ogImage,
) as MediaItem;

function ok<T extends { ok: boolean }>(result: T) {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

describe("navigation", () => {
  it("adds a link to a page at the end", () => {
    const next = ok(
      addNavLink(spec, "footer", "  Start  ", {
        kind: "page",
        pageId: services.id,
      }),
    ).spec;
    expect(next.navigation.footer.at(-1)).toEqual({
      label: "Start",
      target: { kind: "page", pageId: services.id },
    });
    expect(siteSpecSchema.safeParse(next).success).toBe(true);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("adds an external link, and refuses addresses the schema refuses", () => {
    const next = ok(
      addNavLink(spec, "header", "Blog", {
        kind: "external",
        url: "https://example.com/blog",
      }),
    ).spec;
    expect(next.navigation.header.at(-1)?.target.kind).toBe("external");
    for (const url of [
      "javascript:alert(1)",
      "example.com",
      "ftp://x.org",
      "",
    ]) {
      expect(
        addNavLink(spec, "header", "Bad", { kind: "external", url }),
      ).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("refuses a page that does not exist and an empty label", () => {
    expect(
      addNavLink(spec, "header", "Ghost", {
        kind: "page",
        pageId: "page_nope",
      }),
    ).toEqual({ ok: false, reason: "unknown-page" });
    expect(
      addNavLink(spec, "header", "   ", { kind: "page", pageId: home.id }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(relabelNavLink(spec, "header", 0, "")).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("removes, relabels, retargets and moves a link", () => {
    const count = spec.navigation.header.length;
    expect(
      ok(removeNavLink(spec, "header", 0)).spec.navigation.header,
    ).toHaveLength(count - 1);
    expect(
      ok(relabelNavLink(spec, "header", 0, "Welcome")).spec.navigation.header[0]
        .label,
    ).toBe("Welcome");
    expect(
      ok(setNavTarget(spec, "header", 0, { kind: "page", pageId: services.id }))
        .spec.navigation.header[0].target,
    ).toEqual({ kind: "page", pageId: services.id });
    const moved = ok(moveNavLink(spec, "header", 0, 1)).spec.navigation.header;
    expect(moved[1]).toEqual(spec.navigation.header[0]);
    expect(moved[0]).toEqual(spec.navigation.header[1]);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("refuses out-of-range indexes, moves past the ends and no-ops", () => {
    expect(removeNavLink(spec, "header", 99)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
    expect(moveNavLink(spec, "header", 0, -1)).toEqual({
      ok: false,
      reason: "out-of-range",
    });
    expect(
      moveNavLink(spec, "header", spec.navigation.header.length - 1, 1),
    ).toEqual({ ok: false, reason: "out-of-range" });
    expect(
      relabelNavLink(spec, "header", 0, spec.navigation.header[0].label),
    ).toEqual({ ok: false, reason: "unchanged" });
  });
});

describe("site SEO defaults", () => {
  it("changes the template and description", () => {
    const next = ok(
      setSiteSeo(spec, { titleTemplate: "%s | New", description: "Fresh." }),
    ).spec;
    expect(next.meta.seo).toMatchObject({
      titleTemplate: "%s | New",
      description: "Fresh.",
    });
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("refuses an empty template and says unchanged for the same value", () => {
    expect(setSiteSeo(spec, { titleTemplate: " " })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(
      setSiteSeo(spec, { description: spec.meta.seo.description }),
    ).toEqual({ ok: false, reason: "unchanged" });
  });

  it("takes an og image from the library only, and only an image", () => {
    expect(
      ok(setSiteSeo(spec, { ogImage: image.id })).spec.meta.seo.ogImage,
    ).toBe(image.id);
    expect(setSiteSeo(spec, { ogImage: "img_missing" })).toEqual({
      ok: false,
      reason: "not-in-library",
    });
    if (video) {
      expect(setSiteSeo(spec, { ogImage: video.id })).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    expect(
      "ogImage" in ok(setSiteSeo(spec, { ogImage: null })).spec.meta.seo,
    ).toBe(false);
  });

  it("adds a newly uploaded image to the library in the same edit", () => {
    const added: MediaItem = { ...image, id: "img_new_og" };
    const next = ok(setSiteSeo(spec, { ogImage: added.id }, added)).spec;
    expect(next.meta.seo.ogImage).toBe("img_new_og");
    expect(next.mediaLibrary.some((item) => item.id === "img_new_og")).toBe(
      true,
    );
  });
});

describe("page SEO overrides", () => {
  it("sets and clears single fields; null falls back to the default", () => {
    const set = ok(
      setPageSeo(spec, services.id, {
        title: "Our services",
        description: "What we do.",
        noIndex: true,
        ogImage: image.id,
      }),
    ).spec;
    expect(set.pages[1].seo).toEqual({
      title: "Our services",
      description: "What we do.",
      noIndex: true,
      ogImage: image.id,
    });
    const cleared = ok(
      setPageSeo(set, services.id, { title: null, ogImage: null }),
    ).spec;
    expect(cleared.pages[1].seo).toEqual({
      description: "What we do.",
      noIndex: true,
    });
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("treats a blank text as removing the override", () => {
    const next = ok(setPageSeo(spec, home.id, { title: "  " })).spec;
    expect(next.pages[0].seo?.title).toBeUndefined();
  });

  it("removes the whole override, and the key when nothing is left", () => {
    expect(ok(clearPageSeo(spec, home.id)).spec.pages[0].seo).toBeUndefined();
    const only = ok(setPageSeo(spec, services.id, { noIndex: null })).spec;
    expect("seo" in only.pages[1]).toBe(false);
    expect(clearPageSeo(only, services.id)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });

  it("refuses an unknown page and an unknown image", () => {
    expect(setPageSeo(spec, "page_nope", { title: "x" })).toEqual({
      ok: false,
      reason: "unknown-page",
    });
    expect(setPageSeo(spec, home.id, { ogImage: "img_missing" })).toEqual({
      ok: false,
      reason: "not-in-library",
    });
    expect(clearPageSeo(spec, "page_nope")).toEqual({
      ok: false,
      reason: "unknown-page",
    });
  });
});
