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
  it("shows each item as a figure: images with their alt text, the video with controls", async () => {
    const { container } = renderSection(
      build("gallery", variant, { spec: withItems }),
    );
    const region = screen.getByRole("region", { name: "From the oven" });
    expect(region.id).toBe("gallery");
    expect(region.className).toContain(`gallery--${variant}`);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(container.querySelectorAll("li > figure")).toHaveLength(3);
    expect(
      screen.getAllByRole("img").map((img) => img.getAttribute("alt")),
    ).toEqual([
      "A tray of fresh loaves on a wooden counter",
      "A dark rye loaf, sliced",
    ]);
    const video = container.querySelector("video");
    expect(video?.hasAttribute("controls")).toBe(true);
    expect(video?.hasAttribute("autoplay")).toBe(false);
    await expectNoA11yViolations(container);
  });

  it("shows a caption under its item, and no caption element without one", () => {
    const { container } = renderSection(
      build("gallery", variant, { spec: withItems }),
    );
    const captions = [...container.querySelectorAll("figcaption")];
    expect(captions.map((c) => c.textContent)).toEqual(["Today's bake"]);
    expect(captions[0].closest("figure")?.querySelector("img")).not.toBeNull();
  });

  it("leaves out an item whose media is missing from the library", () => {
    renderSection(
      build("gallery", variant, {
        spec: (spec) => {
          withItems(spec);
          // A gallery may hold an id the library lost (the spec check reports it).
          (spec.mediaLibrary as Json[]).splice(
            (spec.mediaLibrary as Json[]).findIndex(
              (m) => m.id === "media_rye",
            ),
            1,
          );
          at(spec, "galleries", 0).items = [{ mediaId: "media_hero" }];
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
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
