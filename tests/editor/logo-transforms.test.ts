import { describe, expect, it } from "vitest";
import { siteSpecSchema, type MediaItem } from "@/spec";
import {
  clearLogo,
  footerLogoState,
  setFooterLogo,
  setLogo,
  setLogoIcon,
  setLogoStyle,
} from "@/editor/logo-transforms";
import { fixtureSpec } from "../renderer/helpers";

// P3.19: pure edits of the header logo. Valid spec out, input untouched,
// a refusal says why.

const spec = fixtureSpec("valid-studio");
const before = JSON.stringify(spec);
const image = spec.mediaLibrary.find((m) => m.kind === "image") as MediaItem;
const video = spec.mediaLibrary.find((m) => m.kind === "video");

function ok<T extends { ok: boolean }>(result: T) {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

describe("setLogo", () => {
  it("points meta.logo at a library image", () => {
    const next = ok(setLogo(spec, image.id)).spec;
    expect(next.meta.logo).toBe(image.id);
    expect(siteSpecSchema.safeParse(next).success).toBe(true);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("adds a newly uploaded image to the library first", () => {
    const added: MediaItem = {
      id: "new-logo",
      kind: "image",
      url: "https://files.example/new.png",
      alt: "Logo",
      width: 100,
      height: 50,
    };
    const next = ok(setLogo(spec, "new-logo", added)).spec;
    expect(next.mediaLibrary.some((m) => m.id === "new-logo")).toBe(true);
    expect(next.meta.logo).toBe("new-logo");
  });

  it("refuses an unknown id and a video", () => {
    expect(setLogo(spec, "nope")).toEqual({ ok: false, reason: "invalid" });
    if (video) expect(setLogo(spec, video.id).ok).toBe(false);
  });

  it("says unchanged for the same logo", () => {
    const once = ok(setLogo(spec, image.id)).spec;
    expect(setLogo(once, image.id)).toEqual({ ok: false, reason: "unchanged" });
  });
});

describe("clearLogo", () => {
  it("removes the logo and its style, and keeps the file in the library", () => {
    const withLogo = ok(setLogo(spec, image.id)).spec;
    const styled = ok(setLogoStyle(withLogo, { size: "lg" })).spec;
    const next = ok(clearLogo(styled)).spec;
    expect(next.meta.logo).toBeUndefined();
    expect(next.meta.logoStyle).toBeUndefined();
    expect(next.mediaLibrary.some((m) => m.id === image.id)).toBe(true);
  });

  it("says unchanged when there is no logo", () => {
    expect(clearLogo(spec)).toEqual({ ok: false, reason: "unchanged" });
  });
});

describe("setLogoStyle", () => {
  const withLogo = ok(setLogo(spec, image.id)).spec;

  it("sets and changes parts, and drops a part set to undefined", () => {
    const a = ok(
      setLogoStyle(withLogo, { backgroundColor: "#ABCDEF", size: "sm" }),
    ).spec;
    expect(a.meta.logoStyle).toEqual({
      backgroundColor: "#ABCDEF",
      size: "sm",
    });
    const b = ok(setLogoStyle(a, { backgroundColor: undefined })).spec;
    expect(b.meta.logoStyle).toEqual({ size: "sm" });
  });

  it("removes the style when no part is left", () => {
    const a = ok(setLogoStyle(withLogo, { size: "lg" })).spec;
    const b = ok(setLogoStyle(a, { size: undefined })).spec;
    expect(b.meta.logoStyle).toBeUndefined();
  });

  it("refuses a style when there is no logo, and a bad colour", () => {
    expect(setLogoStyle(spec, { size: "lg" }).ok).toBe(false);
    expect(setLogoStyle(withLogo, { backgroundColor: "red" })).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});

const footers = (s: typeof spec) =>
  s.pages.flatMap((p) => p.sections).filter((x) => x.type === "footer");
const icon: MediaItem = {
  id: "logo-icon",
  kind: "image",
  url: "https://files.example/icon.png",
  alt: "Logo",
  width: 192,
  height: 192,
};
// A site with no footer logo to start from.
const bare = (() => {
  const raw = JSON.parse(JSON.stringify(spec)) as typeof spec;
  for (const f of footers(raw)) {
    delete (f.content as Record<string, unknown>).logo;
    f.media = [];
  }
  return siteSpecSchema.parse(raw);
})();

describe("the tab icon follows the logo", () => {
  it("setLogo points the favicon at the logo itself until a square copy exists", () => {
    const next = ok(setLogo(bare, image.id)).spec;
    expect(next.meta.favicon).toBe(image.id);
  });

  it("setLogoIcon adds the square copy and makes it the favicon", () => {
    const withLogo = ok(setLogo(bare, image.id)).spec;
    const next = ok(setLogoIcon(withLogo, image.id, icon)).spec;
    expect(next.meta.favicon).toBe("logo-icon");
    expect(next.mediaLibrary.some((m) => m.id === "logo-icon")).toBe(true);
  });

  it("setLogoIcon is refused when the logo has been changed in the meantime", () => {
    const withLogo = ok(setLogo(bare, image.id)).spec;
    expect(setLogoIcon(withLogo, "another", icon).ok).toBe(false);
  });

  it("a new logo replaces an earlier square copy, and Remove Logo clears the favicon", () => {
    const a = ok(
      setLogoIcon(ok(setLogo(bare, image.id)).spec, image.id, icon),
    ).spec;
    const other = spec.mediaLibrary.find(
      (m) => m.kind === "image" && m.id !== image.id,
    ) as MediaItem;
    expect(ok(setLogo(a, other.id)).spec.meta.favicon).toBe(other.id);
    expect(ok(clearLogo(a)).spec.meta.favicon).toBeUndefined();
  });
});

describe("the small logo in the footer", () => {
  const withLogo = ok(setLogo(bare, image.id)).spec;

  it("is off by default and says so when the site has no footer", () => {
    expect(footerLogoState(withLogo)).toBe("off");
    const noFooter = JSON.parse(JSON.stringify(withLogo)) as typeof spec;
    for (const p of noFooter.pages)
      p.sections = p.sections.filter((x) => x.type !== "footer");
    expect(footerLogoState(siteSpecSchema.parse(noFooter))).toBe("no-footer");
  });

  it("turns on: every footer gets the logo, and its media list follows", () => {
    const next = ok(setFooterLogo(withLogo, true)).spec;
    expect(footerLogoState(next)).toBe("on");
    for (const f of footers(next)) {
      expect((f.content as { logo?: string }).logo).toBe(image.id);
      expect(f.media).toContain(image.id);
    }
  });

  it("turns off: the logo leaves the footers and the file stays in the library", () => {
    const on = ok(setFooterLogo(withLogo, true)).spec;
    const off = ok(setFooterLogo(on, false)).spec;
    expect(footerLogoState(off)).toBe("off");
    for (const f of footers(off)) {
      expect((f.content as { logo?: string }).logo).toBeUndefined();
      expect(f.media).not.toContain(image.id);
    }
    expect(off.mediaLibrary.some((m) => m.id === image.id)).toBe(true);
  });

  it("follows a new logo, and goes with Remove Logo", () => {
    const on = ok(setFooterLogo(withLogo, true)).spec;
    const other = spec.mediaLibrary.find(
      (m) => m.kind === "image" && m.id !== image.id,
    ) as MediaItem;
    const changed = ok(setLogo(on, other.id)).spec;
    for (const f of footers(changed))
      expect((f.content as { logo?: string }).logo).toBe(other.id);
    const gone = ok(clearLogo(changed)).spec;
    for (const f of footers(gone))
      expect((f.content as { logo?: string }).logo).toBeUndefined();
  });

  it("is refused without a logo, and unchanged when already so", () => {
    expect(setFooterLogo(bare, true).ok).toBe(false);
    expect(setFooterLogo(withLogo, false)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });
});
