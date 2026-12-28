import { describe, expect, it } from "vitest";
import {
  PLACEHOLDER_TEXTS,
  publishBlockers,
  publishFindings,
  reviewFinding,
  type SiteSpec,
} from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P11.1: what stops a site going live (blockers) and what only warns. Pure.

const clean = () => structuredClone(fixtureSpec("valid-small")) as SiteSpec;
const codes = (spec: SiteSpec) => publishFindings(spec).map((f) => f.code);

describe("publishFindings", () => {
  it("finds nothing in a finished site", () => {
    expect(publishFindings(clean())).toEqual([]);
    expect(publishBlockers(clean())).toEqual([]);
  });

  it("blocks a colour pair that fails contrast, naming the colour", () => {
    const spec = clean();
    spec.design.tokens.colors.text = "#eeeeee";
    const found = publishFindings(spec).filter((f) => f.code === "contrast");
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((f) => f.severity === "block")).toBe(true);
    expect(found[0].where).toContain("design.tokens.colors");
  });

  it("blocks placeholder text in a visible section", () => {
    const spec = clean();
    (spec.pages[0].sections[0].content as Record<string, unknown>).heading =
      PLACEHOLDER_TEXTS[0];
    const found = publishFindings(spec).filter((f) => f.code === "placeholder");
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe("block");
    expect(found[0].where).toBe("Home");
    expect(found[0].detail).toBe(PLACEHOLDER_TEXTS[0]);
  });

  it("finds placeholder text nested in lists, and ignores case and spacing", () => {
    const spec = clean();
    const section = spec.pages[0].sections[0];
    (section.content as Record<string, unknown>).items = [
      { title: `  ${PLACEHOLDER_TEXTS[0].toUpperCase()} ` },
    ];
    expect(codes(spec)).toContain("placeholder");
  });

  it("ignores placeholder text in a hidden section", () => {
    const spec = clean();
    const section = spec.pages[0].sections[0];
    (section.content as Record<string, unknown>).heading = PLACEHOLDER_TEXTS[0];
    section.visible = false;
    expect(codes(spec)).not.toContain("placeholder");
  });

  it("does not flag text that only contains a placeholder phrase", () => {
    const spec = clean();
    (spec.pages[0].sections[0].content as Record<string, unknown>).heading =
      `${PLACEHOLDER_TEXTS[0]} and more`;
    expect(codes(spec)).not.toContain("placeholder");
  });

  it("blocks an image whose alt text is only spaces", () => {
    const spec = clean();
    const image = spec.mediaLibrary.find((m) => m.kind === "image");
    if (!image || image.kind !== "image") throw new Error("fixture has image");
    image.alt = "   ";
    const found = publishFindings(spec).filter((f) => f.code === "alt");
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe("block");
  });

  describe("video captions", () => {
    const withVideo = (source: unknown, captions?: unknown) => {
      const spec = clean();
      spec.mediaLibrary.push({
        id: "media_v",
        kind: "video",
        title: "Tour",
        source,
        ...(captions ? { captions } : {}),
      } as never);
      return spec;
    };
    const file = {
      type: "upload",
      url: "org/a/b/c.mp4",
      mimeType: "video/mp4",
    };

    it("warns, and does not block, for a video file with no captions", () => {
      const found = publishFindings(withVideo(file)).filter(
        (f) => f.code === "captions",
      );
      expect(found).toHaveLength(1);
      expect(found[0].severity).toBe("warn");
      expect(publishBlockers(withVideo(file))).toEqual([]);
    });

    it("is quiet when the file has captions", () => {
      const spec = withVideo(file, [{ language: "en", url: "org/a/c.vtt" }]);
      expect(codes(spec)).not.toContain("captions");
    });

    it("is quiet for a YouTube video, which has its own captions", () => {
      const spec = withVideo({ type: "youtube", videoId: "dQw4w9WgXcQ" });
      expect(codes(spec)).not.toContain("captions");
    });
  });

  describe("privacy notice", () => {
    const withContactForm = (pageTitle?: string, slug?: string) => {
      const spec = clean();
      spec.pages[0].sections.push({
        id: "sec_contact",
        type: "contact",
        variant: spec.pages[0].sections[0].variant,
        content: { heading: "Write to us", formId: spec.forms[0].id },
        media: [],
        visible: true,
      } as never);
      if (pageTitle) {
        spec.pages.push({
          id: "page_added_p",
          slug: slug ?? "p",
          title: pageTitle,
          sections: [],
        });
      }
      return spec;
    };

    it("warns, and does not block, when a contact form has no privacy page", () => {
      const spec = withContactForm();
      const found = publishFindings(spec).filter((f) => f.code === "privacy");
      expect(found).toHaveLength(1);
      expect(found[0].severity).toBe("warn");
      expect(publishBlockers(spec)).toEqual([]);
    });

    it("is quiet when a page is named for privacy, by title or address", () => {
      expect(codes(withContactForm("Privacy Notice"))).not.toContain("privacy");
      expect(codes(withContactForm("Legal", "privacy-policy"))).not.toContain(
        "privacy",
      );
    });

    it("is quiet when there is no contact form", () => {
      expect(codes(clean())).not.toContain("privacy");
    });

    it("does not count a hidden contact section", () => {
      const spec = withContactForm();
      spec.pages[0].sections.at(-1)!.visible = false;
      expect(codes(spec)).not.toContain("privacy");
    });
  });
});

describe("reviewFinding", () => {
  it("is quiet when review was never used (review is optional)", () => {
    expect(
      reviewFinding({
        version: 4,
        approvedVersion: null,
        changesRequested: false,
      }),
    ).toBeNull();
  });
  it("is quiet when the approval is of this very version", () => {
    expect(
      reviewFinding({
        version: 4,
        approvedVersion: 4,
        changesRequested: false,
      }),
    ).toBeNull();
  });
  it("warns when the approval is of an older version", () => {
    const found = reviewFinding({
      version: 4,
      approvedVersion: 2,
      changesRequested: false,
    });
    expect(found?.severity).toBe("warn");
    expect(found?.code).toBe("review");
    expect(found?.detail).toContain("2");
    expect(found?.detail).toContain("4");
  });
  it("warns when changes are still asked for on this version", () => {
    const found = reviewFinding({
      version: 4,
      approvedVersion: 3,
      changesRequested: true,
    });
    expect(found?.code).toBe("review");
  });
});
