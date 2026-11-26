import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import {
  build,
  captionedVideo,
  renderSection,
  vimeoVideo,
  youtubeVideo,
} from "./helpers";

describe.each(sectionVariants.hero)("Hero, %s variant", (variant) => {
  it("shows the content with the page's one h1, buttons and a labelled region", async () => {
    const { container } = renderSection(build("hero", variant));

    const h1 = screen.getAllByRole("heading", { level: 1 });
    expect(h1).toHaveLength(1);
    expect(h1[0].textContent).toBe("Fresh bread, every morning");
    expect(screen.getByText("Baked on site from 5am.")).toBeTruthy();

    expect(
      screen.getByRole("link", { name: "See the menu" }).getAttribute("href"),
    ).toBe("/");
    expect(
      screen.getByRole("link", { name: "Find us" }).getAttribute("href"),
    ).toBe("#contact");
    expect(
      screen.getByRole("region", { name: "Fresh bread, every morning" }).id,
    ).toBe("hero");
    await expectNoA11yViolations(container);
  });

  it("renders the heading alone (no optional field)", async () => {
    const { container } = renderSection(
      build("hero", variant, { replaceContent: { heading: "Hello" } }),
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Hello");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(container.querySelector("img, video, iframe")).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("copes with very long words and long text", async () => {
    const long = "Supercalifragilistic".repeat(12);
    const { container } = renderSection(
      build("hero", variant, {
        content: (c) => {
          c.heading = long;
          c.subheading = `${long} ${"words ".repeat(200)}`;
          (c.primaryButton as Record<string, unknown>).label = long;
        },
      }),
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(long);
    await expectNoA11yViolations(container);
  });

  it("never autoplays a video and gives it controls, a poster and captions", async () => {
    const { container } = renderSection(
      build("hero", variant, {
        media: [captionedVideo],
        content: (c) => {
          c.visual = "media_captioned";
        },
      }),
    );
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.hasAttribute("autoplay")).toBe(false);
    expect(video?.hasAttribute("controls")).toBe(true);
    expect(video?.getAttribute("poster")).toBe(
      "https://images.example.com/hero.jpg",
    );
    expect(video?.getAttribute("aria-label")).toBe(
      "The baker explains the sourdough",
    );
    const track = container.querySelector("track");
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("src")).toBe("/media/talk.en.vtt");
    await expectNoA11yViolations(container);
  });

  it("embeds a hosted video from a fixed address built from its id", async () => {
    const yt = renderSection(
      build("hero", variant, {
        media: [youtubeVideo],
        content: (c) => {
          c.visual = "media_yt";
        },
      }),
    );
    const frame = yt.container.querySelector("iframe");
    expect(frame?.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(frame?.getAttribute("title")).toBe("A tour of the bakery");
    await expectNoA11yViolations(yt.container, { iframes: false });
    yt.unmount();

    const vimeo = renderSection(
      build("hero", variant, {
        media: [vimeoVideo],
        content: (c) => {
          c.visual = "media_vimeo";
        },
      }),
    );
    expect(vimeo.container.querySelector("iframe")?.getAttribute("src")).toBe(
      "https://player.vimeo.com/video/76979871",
    );
    await expectNoA11yViolations(vimeo.container, { iframes: false });
  });
});

describe("Hero images", () => {
  it.each(["centered", "split"] as const)(
    "%s: the picture has the spec's alt text and size",
    async (variant) => {
      const { container } = renderSection(build("hero", variant));
      const img = screen.getByRole("img");
      expect(img.getAttribute("alt")).toBe(
        "A tray of fresh loaves on a wooden counter",
      );
      expect(img.getAttribute("width")).toBe("1600");
      expect(img.getAttribute("height")).toBe("900");
      expect(img.getAttribute("loading")).toBe("eager");
      await expectNoA11yViolations(container);
    },
  );

  it("background: the picture is a decorative backdrop (empty alt), the text sits on a panel", async () => {
    const { container } = renderSection(build("hero", "background"));
    const img = container.querySelector("img");
    expect(img?.getAttribute("alt")).toBe("");
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector(".hero__panel h1")).not.toBeNull();
    await expectNoA11yViolations(container);
  });

  it("background: a video is not played behind the text; its poster is the backdrop and the player sits under the text", async () => {
    const { container } = renderSection(
      build("hero", "background", {
        media: [captionedVideo],
        content: (c) => {
          c.visual = "media_captioned";
        },
      }),
    );
    expect(
      container.querySelector(".hero__backdrop")?.getAttribute("alt"),
    ).toBe("");
    expect(
      container.querySelector(".hero__panel video[controls]"),
    ).not.toBeNull();
    expect(container.querySelector("video[autoplay]")).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("split without a visual is text only", async () => {
    const { container } = renderSection(
      build("hero", "split", {
        content: (c) => {
          delete c.visual;
        },
        envelope: (s) => {
          s.media = [];
        },
      }),
    );
    expect(container.querySelector(".hero--no-visual")).not.toBeNull();
    await expectNoA11yViolations(container);
  });
});
