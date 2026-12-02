import { describe, expect, it } from "vitest";
import {
  brandStepSchema,
  questionnaireAnswersSchema,
  siteSpecSchema,
  starterSpec,
} from "@/spec";
import bakery from "../fixtures/questionnaire/bakery.json";
import { fixtureSpec } from "../renderer/helpers";

// P3.14: an uploaded logo in the answers, and where it goes in the site.

const logo = {
  url: "https://files.example/storage/v1/object/public/media/org/x/logo.png",
  width: 640,
  height: 200,
};
const icon = {
  url: "https://files.example/storage/v1/object/public/media/org/x/icon.png",
  width: 192,
  height: 192,
};
const base = { fontMood: "modern" } as const;
const input = {
  siteId: "11111111-1111-4111-8111-111111111111",
  now: "2026-01-01T00:00:00.000Z",
  updatedBy: "22222222-2222-4222-8222-222222222222",
};
const withLogo = (brand: Record<string, unknown>) =>
  questionnaireAnswersSchema.parse({
    ...bakery,
    brand: { ...bakery.brand, ...brand },
  });

describe("brand.logo in the answers", () => {
  const check = (value: unknown) =>
    brandStepSchema.safeParse({ ...base, logo: value });

  it("takes a stored picture with its size, and optionally its icon", () => {
    expect(check(logo).success).toBe(true);
    expect(check({ ...logo, icon }).success).toBe(true);
    expect(brandStepSchema.safeParse(base).success).toBe(true);
  });

  it("refuses anything else", () => {
    expect(check({ ...logo, extra: 1 }).success).toBe(false);
    expect(check({ ...logo, width: 0 }).success).toBe(false);
    expect(check({ url: logo.url, width: 10 }).success).toBe(false);
    expect(check({ ...logo, url: "javascript:alert(1)" }).success).toBe(false);
    expect(check({ ...logo, icon: { url: icon.url } }).success).toBe(false);
  });
});

describe("meta.logo in the spec", () => {
  const withMeta = (logoId: unknown, mediaLibrary: unknown[]) => {
    const spec = structuredClone(fixtureSpec("valid-studio")) as unknown as {
      meta: Record<string, unknown>;
      mediaLibrary: unknown[];
    };
    spec.meta.logo = logoId;
    // Added to the fixture's own library: its sections use that media.
    spec.mediaLibrary = [...spec.mediaLibrary, ...mediaLibrary];
    return siteSpecSchema.safeParse(spec);
  };
  const image = {
    id: "logo",
    kind: "image",
    url: logo.url,
    alt: "Logo",
    width: 640,
    height: 200,
  };

  it("points at an image of the library", () => {
    expect(withMeta("logo", [image]).success).toBe(true);
  });

  it("refuses an id that is not in the library, or that is not an image", () => {
    expect(withMeta("logo", []).success).toBe(false);
    expect(withMeta("missing", [image]).success).toBe(false);
    expect(
      withMeta("logo", [
        {
          id: "logo",
          kind: "video",
          source: {
            type: "url",
            url: "https://a.example/v.mp4",
            mimeType: "video/mp4",
          },
          title: "A video",
        },
      ]).success,
    ).toBe(false);
  });

  it("is optional", () => {
    expect(siteSpecSchema.safeParse(fixtureSpec("valid-studio")).success).toBe(
      true,
    );
  });
});

describe("starterSpec with an uploaded logo", () => {
  it("adds no media and no logo when none was uploaded", () => {
    const spec = starterSpec(withLogo({}), input);
    expect(spec.mediaLibrary).toEqual([]);
    expect(spec.meta.logo).toBeUndefined();
    expect(spec.meta.favicon).toBeUndefined();
  });

  it("adds the logo to the library with the business name as its alt text, and uses it", () => {
    const spec = starterSpec(withLogo({ logo }), input);
    expect(spec.mediaLibrary).toEqual([
      {
        id: "logo",
        kind: "image",
        url: logo.url,
        alt: "Fennel & Flour Bakery",
        width: 640,
        height: 200,
      },
    ]);
    expect(spec.meta.logo).toBe("logo");
    // No icon copy: the logo is the browser-tab icon too.
    expect(spec.meta.favicon).toBe("logo");
  });

  it("uses the resized icon as the browser-tab icon when there is one", () => {
    const spec = starterSpec(withLogo({ logo: { ...logo, icon } }), input);
    expect(spec.mediaLibrary.map((m) => m.id)).toEqual(["logo", "icon"]);
    expect(spec.mediaLibrary[1]).toMatchObject({
      url: icon.url,
      width: 192,
      height: 192,
    });
    expect(spec.meta.logo).toBe("logo");
    expect(spec.meta.favicon).toBe("icon");
  });

  it("keeps the answers as they were given", () => {
    const answers = withLogo({ logo: { ...logo, icon } });
    const spec = starterSpec(answers, input);
    expect(spec.source).toMatchObject({
      questionnaireAnswers: { brand: { logo } },
    });
  });
});
