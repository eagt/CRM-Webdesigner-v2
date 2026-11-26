import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, captionedVideo, renderSection, youtubeVideo } from "./helpers";

describe.each(sectionVariants.about)("About, %s variant", (variant) => {
  it("shows an h2, one paragraph per blank-line-separated block, in a labelled region", async () => {
    const { container } = renderSection(build("about", variant));
    expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Our story",
    );
    expect(container.querySelectorAll("p.section-text").length).toBe(2);
    expect(screen.getByText("We opened in 2012.")).toBeTruthy();
    expect(screen.getByText("Everything is made by hand.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Our story" }).id).toBe("about");
    await expectNoA11yViolations(container);
  });

  it("renders without a visual", async () => {
    const { container } = renderSection(
      build("about", variant, {
        content: (c) => {
          delete c.visual;
        },
        envelope: (s) => {
          s.media = [];
        },
      }),
    );
    expect(container.querySelector("img, video, iframe")).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("copes with a very long text and a single line", async () => {
    const { container } = renderSection(
      build("about", variant, {
        content: (c) => {
          c.body = Array.from(
            { length: 40 },
            (_, i) => `Paragraph ${i} ${"word ".repeat(60)}`,
          ).join("\n\n");
        },
      }),
    );
    expect(container.querySelectorAll("p.section-text")).toHaveLength(40);
    await expectNoA11yViolations(container);
  });
});

describe("About visual", () => {
  it.each(["image-left", "image-right"] as const)(
    "%s: the picture has the spec's alt text",
    async (variant) => {
      const { container } = renderSection(build("about", variant));
      expect(screen.getByRole("img").getAttribute("alt")).toBe(
        "A tray of fresh loaves on a wooden counter",
      );
      await expectNoA11yViolations(container);
    },
  );

  it("image-left puts the picture before the text, image-right after it", () => {
    const order = (variant: string) => {
      const { container, unmount } = renderSection(build("about", variant));
      const kids = [...container.querySelector(".about__inner")!.children].map(
        (el) => (el.matches("img") ? "visual" : "copy"),
      );
      unmount();
      return kids;
    };
    expect(order("image-left")).toEqual(["visual", "copy"]);
    expect(order("image-right")).toEqual(["copy", "visual"]);
  });

  it("text variant leaves the visual out", () => {
    const { container } = renderSection(build("about", "text"));
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows a video with controls and no autoplay", async () => {
    const { container } = renderSection(
      build("about", "image-left", {
        media: [captionedVideo],
        content: (c) => {
          c.visual = "media_captioned";
        },
      }),
    );
    const video = container.querySelector("video");
    expect(video?.hasAttribute("controls")).toBe(true);
    expect(video?.hasAttribute("autoplay")).toBe(false);
    await expectNoA11yViolations(container);
  });

  it("embeds a hosted video with a title", async () => {
    const { container } = renderSection(
      build("about", "image-right", {
        media: [youtubeVideo],
        content: (c) => {
          c.visual = "media_yt";
        },
      }),
    );
    expect(container.querySelector("iframe")?.getAttribute("title")).toBe(
      "A tour of the bakery",
    );
    await expectNoA11yViolations(container, { iframes: false });
  });
});
