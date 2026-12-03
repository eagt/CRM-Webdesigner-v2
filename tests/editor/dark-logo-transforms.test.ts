import { describe, expect, it } from "vitest";
import type { ImageMedia, SiteSpec } from "@/spec";
import { clearDarkLogo, setDarkLogo, setLogo } from "@/editor/logo-transforms";
import { addDarkTheme, removeDarkTheme } from "@/editor/token-transforms";
import { fixtureSpec } from "../renderer/helpers";

// P3.21: pure edits of the dark-theme logo. Valid spec out, input untouched,
// a refusal says why.

function ok<T extends { ok: boolean }>(result: T) {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

const studio = fixtureSpec("valid-studio");
const withDark: SiteSpec = ok(addDarkTheme(studio)).spec;
const before = JSON.stringify(withDark);
const image = studio.mediaLibrary.find((m) => m.kind === "image")!;
const video = studio.mediaLibrary.find((m) => m.kind === "video")!;
const uploaded: ImageMedia = {
  id: "img_dark_logo",
  kind: "image",
  url: "https://cdn.test/logo-white.png",
  alt: "logo white",
  width: 600,
  height: 180,
};

describe("setDarkLogo", () => {
  it("adds a newly uploaded image to the library and points meta.darkLogo at it", () => {
    const next = ok(setDarkLogo(withDark, uploaded.id, uploaded)).spec;
    expect(next.meta.darkLogo).toBe(uploaded.id);
    expect(next.mediaLibrary.at(-1)).toEqual(uploaded);
    expect(JSON.stringify(withDark)).toBe(before);
  });

  it("uses an image already in the library", () => {
    expect(ok(setDarkLogo(withDark, image.id)).spec.meta.darkLogo).toBe(
      image.id,
    );
  });

  it("leaves the main logo and the tab icon alone", () => {
    const logo = ok(setLogo(withDark, image.id)).spec;
    const next = ok(setDarkLogo(logo, uploaded.id, uploaded)).spec;
    expect(next.meta.logo).toBe(image.id);
    expect(next.meta.favicon).toBe(logo.meta.favicon);
  });

  it("is refused on a site without a dark theme", () => {
    expect(setDarkLogo(studio, uploaded.id, uploaded)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("refuses an unknown id and a video, and says unchanged for the same logo", () => {
    expect(setDarkLogo(withDark, "img_nowhere").ok).toBe(false);
    expect(setDarkLogo(withDark, video.id).ok).toBe(false);
    const once = ok(setDarkLogo(withDark, image.id)).spec;
    expect(setDarkLogo(once, image.id)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });
});

describe("clearDarkLogo", () => {
  it("removes meta.darkLogo and keeps the file in the library", () => {
    const set = ok(setDarkLogo(withDark, uploaded.id, uploaded)).spec;
    const next = ok(clearDarkLogo(set)).spec;
    expect(next.meta).not.toHaveProperty("darkLogo");
    expect(next.mediaLibrary.some((m) => m.id === uploaded.id)).toBe(true);
  });

  it("says unchanged when there is no dark logo", () => {
    expect(clearDarkLogo(withDark)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });
});

describe("the dark logo and the dark theme", () => {
  it("stays in the spec when the dark theme is removed, and is back with it", () => {
    const set = ok(setDarkLogo(withDark, uploaded.id, uploaded)).spec;
    const light = ok(removeDarkTheme(set)).spec;
    expect(light.meta.darkLogo).toBe(uploaded.id);
    expect(ok(addDarkTheme(light)).spec.meta.darkLogo).toBe(uploaded.id);
  });
});
