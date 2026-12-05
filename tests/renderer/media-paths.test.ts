import { describe, expect, it } from "vitest";
import { planPage } from "@/renderer";
import { renderPageHtml } from "@/renderer/html";
import { readSectionCss } from "@/renderer/section-css";
import { editedSpec, fixtureSpec } from "./helpers";

// P9.2: the export copies the media into its own folder, so a page must write
// each media address as the copied file's path. `mediaPaths` maps a library
// address to the file's path from the site's root; the renderer writes it
// relative to the page's folder (or under the base path for root links).

const sectionCss = readSectionCss();

const paths = {
  "/media/team.jpg": "media/img_team.jpg",
  "/media/showreel.mp4": "media/vid_showreel.mp4",
  "/media/showreel.en.vtt": "media/vid_showreel.1.en.vtt",
  "https://assets.studio-north.example/og.jpg": "media/img_og.jpg",
  "https://assets.studio-north.example/icon.png": "media/img_icon.png",
};

describe("planPage: mediaPaths", () => {
  it("writes each mapped address relative to the page's folder", () => {
    const plan = planPage(fixtureSpec("valid-studio"), "services", {
      links: "relative",
      mediaPaths: paths,
    });
    const team = plan.context.media.img_team;
    expect(team?.kind === "image" && team.url).toBe("../media/img_team.jpg");
    expect(plan.head.favicon).toBe("../media/img_icon.png");
    const reel = plan.context.media.vid_showreel;
    expect(reel?.kind === "video" && reel.source.type === "upload").toBe(true);
    if (reel?.kind === "video" && reel.source.type === "upload") {
      expect(reel.source.url).toBe("../media/vid_showreel.mp4");
      expect(reel.captions?.[0]?.url).toBe("../media/vid_showreel.1.en.vtt");
      // Not in the map: kept as it is.
      expect(reel.captions?.[1]?.url).toBe("/media/showreel.de.vtt");
    }
  });

  it("writes paths from the home page with no ../", () => {
    const plan = planPage(fixtureSpec("valid-studio"), "", {
      links: "relative",
      mediaPaths: paths,
    });
    expect(plan.head.favicon).toBe("media/img_icon.png");
  });

  it("gives the social image the site's domain in front of the copied file", () => {
    const plan = planPage(fixtureSpec("valid-studio"), "services", {
      links: "relative",
      mediaPaths: paths,
    });
    expect(plan.head.ogImage?.url).toBe(
      "https://studio-north.example/media/img_og.jpg",
    );
  });

  it("keeps the social image relative when the site has no domain", () => {
    const spec = editedSpec("valid-studio", (json) => {
      (json as { meta: { domain?: unknown } }).meta.domain = undefined;
      delete (json as { meta: { domain?: unknown } }).meta.domain;
    });
    const plan = planPage(spec, "services", {
      links: "relative",
      mediaPaths: paths,
    });
    expect(plan.head.ogImage?.url).toBe("../media/img_og.jpg");
  });

  it("writes root paths under the base path for root links", () => {
    const plan = planPage(fixtureSpec("valid-studio"), "services", {
      basePath: "/site",
      mediaPaths: paths,
    });
    expect(plan.head.favicon).toBe("/site/media/img_icon.png");
  });

  it("leaves the spec's addresses alone without the option", () => {
    const plan = planPage(fixtureSpec("valid-studio"), "services", {
      links: "relative",
    });
    const team = plan.context.media.img_team;
    expect(team?.kind === "image" && team.url).toBe("/media/team.jpg");
  });

  it("rewrites srcset copies too", () => {
    const spec = editedSpec("valid-studio", (json) => {
      const lib = (json as { mediaLibrary: Record<string, unknown>[] })
        .mediaLibrary;
      const team = lib.find((m) => m.id === "img_team");
      if (team) team.variants = [{ url: "/media/team-480.jpg", width: 480 }];
    });
    const html = renderPageHtml(spec, "", {
      sectionCss,
      links: "relative",
      fonts: "none",
      mediaPaths: {
        ...paths,
        "/media/team-480.jpg": "media/img_team.480w.jpg",
      },
    });
    expect(html).toContain("media/img_team.480w.jpg 480w");
    expect(html).not.toContain("/media/team");
  });
});
