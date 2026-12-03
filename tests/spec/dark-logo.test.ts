import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION, siteSpecSchema } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P3.21: an optional second logo for the dark theme, `meta.darkLogo`: an image
// of the media library, additive, no schema version change.

const studio = fixtureSpec("valid-studio");
const image = studio.mediaLibrary.find((m) => m.kind === "image")!;
const video = studio.mediaLibrary.find((m) => m.kind === "video")!;
const withDarkLogo = (id: string) => ({
  ...studio,
  meta: { ...studio.meta, darkLogo: id },
});

describe("meta.darkLogo", () => {
  it("is optional: a site without one is valid as it is", () => {
    expect(studio.meta).not.toHaveProperty("darkLogo");
    expect(siteSpecSchema.safeParse(studio).success).toBe(true);
  });

  it("takes an image of the media library", () => {
    const parsed = siteSpecSchema.safeParse(withDarkLogo(image.id));
    expect(parsed.success).toBe(true);
    expect(parsed.data?.meta.darkLogo).toBe(image.id);
  });

  it("refuses an id that is not in the library, and a video", () => {
    const missing = siteSpecSchema.safeParse(withDarkLogo("img_nowhere"));
    expect(missing.success).toBe(false);
    expect(missing.error?.issues[0]?.path).toEqual(["meta", "darkLogo"]);
    const moving = siteSpecSchema.safeParse(withDarkLogo(video.id));
    expect(moving.success).toBe(false);
    expect(moving.error?.issues[0]?.path).toEqual(["meta", "darkLogo"]);
  });

  it("needs no schema version change", () => {
    const parsed = siteSpecSchema.parse(withDarkLogo(image.id));
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.schemaVersion).toBe(studio.schemaVersion);
  });
});
