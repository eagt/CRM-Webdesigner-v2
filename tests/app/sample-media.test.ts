import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withLocalSampleImages } from "@/app/(site)/dev/site/sample-media";
import { siteSpecSchema } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// The sample site's pictures were on a host that does not exist, so the editor
// showed broken images. The editor's sample draws local files instead.

describe("withLocalSampleImages", () => {
  const spec = withLocalSampleImages(fixtureSpec("valid-studio"));
  const images = spec.mediaLibrary.filter((item) => item.kind === "image");

  it("points every image at a file in public/media that exists", () => {
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
      expect(image.url).toMatch(/^\/media\/sample-[a-z0-9_-]+\.svg$/);
      expect(existsSync(join(process.cwd(), "public", image.url))).toBe(true);
    }
  });

  it("changes only the image addresses and is still a valid spec", () => {
    const before = fixtureSpec("valid-studio");
    expect(spec.mediaLibrary.map((item) => item.id)).toEqual(
      before.mediaLibrary.map((item) => item.id),
    );
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });
});
