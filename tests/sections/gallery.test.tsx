import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, type Json } from "../spec/helpers";
import { build, captionedVideo, renderSection } from "./helpers";

const image = (id: string, alt: string): Json => ({
  id,
  kind: "image",
  url: `https://images.example.com/${id}.jpg`,
  width: 1200,
  height: 800,
  alt,
});

/** The example's gallery with a second image and a video added. */
const withItems = (spec: Json) => {
  (spec.mediaLibrary as Json[]).push(
    image("media_rye", "A dark rye loaf, sliced"),
    captionedVideo,
  );
  at(spec, "galleries", 0).items = [
    { mediaId: "media_hero", caption: "Today's bake" },
    { mediaId: "media_rye" },
    { mediaId: "media_captioned" },
  ];
};

describe.each(sectionVariants.gallery)("Gallery, %s variant", (variant) => {
  it("shows the heading and each image of the gallery with its alt text", async () => {
    const { container } = renderSection(
      build("gallery", variant, { spec: withItems }),
    );
    const region = screen.getByRole("region", { name: "From the oven" });
    expect(region.id).toBe("gallery");
    expect(region.className).toContain(`gallery--${variant}`);
    expect(
      screen.getAllByRole("img").map((img) => img.getAttribute("alt")),
    ).toEqual([
      "A tray of fresh loaves on a wooden counter",
      "A dark rye loaf, sliced",
    ]);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await expectNoA11yViolations(container);
  });

  it("leaves out what is not an image, and the captions (they arrive with P8.2)", () => {
    renderSection(build("gallery", variant, { spec: withItems }));
    expect(document.querySelector("video, iframe")).toBeNull();
    expect(screen.queryByText("Today's bake")).toBeNull();
  });

  it("without a heading is still a named region", async () => {
    const { container } = renderSection(
      build("gallery", variant, {
        content: (c) => {
          delete c.heading;
        },
      }),
    );
    expect(screen.getByRole("region", { name: "Gallery" })).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("with an empty gallery shows the heading and no list", async () => {
    const { container } = renderSection(
      build("gallery", variant, {
        spec: (spec) => {
          at(spec, "galleries", 0).items = [];
        },
      }),
    );
    expect(screen.getByRole("heading", { level: 2 })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    await expectNoA11yViolations(container);
  });
});
