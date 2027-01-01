import { describe, expect, it } from "vitest";
import {
  applyContent,
  baselineSource,
  carryOverTeamWork,
  generatedContentSchema,
  planContent,
  updatePhotos,
  writtenRecord,
} from "@/ai";
import {
  PROOF_GALLERY_ID,
  siteSpecSchema,
  starterSpec,
  type ProofPhoto,
  type QuestionnaireAnswers,
  type Section,
  type SiteSpec,
} from "@/spec";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited } from "./helpers";

/**
 * Edit Answers reaches the photo gallery of an existing site without a
 * whole-site rewrite and without the AI (P3.25c), like the reviews (P3.25a).
 * Only references change: the stored files are never removed. `written.photos`
 * records what code last put in, which tells a gallery the answers made from
 * one the team changed by hand.
 */

const NOW = "2027-01-01T10:00:00.000Z";
const BASE =
  "https://media.example/storage/v1/object/public/media/org/o/company/c/client-photo";
const A: ProofPhoto = {
  url: `${BASE}/1/photo.jpg`,
  width: 1600,
  height: 900,
  alt: "The shop front at dawn",
};
const B: ProofPhoto = {
  url: `${BASE}/2/photo.png`,
  width: 800,
  height: 800,
  alt: "Loaves cooling on a wire rack",
};
const C: ProofPhoto = {
  url: `${BASE}/3/photo.webp`,
  width: 1200,
  height: 800,
  alt: "The baker shaping dough",
};

const withPhotos = (photos: ProofPhoto[] | undefined) =>
  edited(bakery(), (a) => {
    if (photos) a.proof = { photos: structuredClone(photos) };
  });

/** A site as a whole-site write makes it. */
function written(answers: QuestionnaireAnswers): SiteSpec {
  const plan = planContent(answers);
  const recorded = loadClaudeFixture("site-content-bakery").response
    .toolUses?.[0]?.input as Record<string, Record<string, unknown>>;
  const input: Record<string, unknown> = { seo: recorded.seo };
  for (const slot of plan.slots) input[slot] = { ...recorded[slot] };
  const content = generatedContentSchema(plan, answers).parse(input);
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: NOW,
    updatedBy: "user_1",
  });
  return applyContent(starter, answers, { content, plan }).spec;
}

/** The same site after Edit Answers: only the answers differ. */
const withAnswers = (
  spec: SiteSpec,
  answers: QuestionnaireAnswers,
): SiteSpec =>
  spec.source.origin === "questionnaire"
    ? { ...spec, source: { ...spec.source, questionnaireAnswers: answers } }
    : spec;

const all = (spec: SiteSpec) => spec.pages.flatMap((p) => p.sections);
const gallerySection = (spec: SiteSpec) =>
  all(spec).find(
    (s) => s.type === "gallery" && s.content.galleryId === PROOF_GALLERY_ID,
  );
/** What the gallery shows, in order: the picture's address and description. */
const shown = (spec: SiteSpec) => {
  const gallery = spec.galleries.find((g) => g.id === PROOF_GALLERY_ID);
  return (gallery?.items ?? []).map(({ mediaId }) => {
    const item = spec.mediaLibrary.find((m) => m.id === mediaId);
    return item?.kind === "image"
      ? { url: item.url, alt: item.alt, width: item.width, height: item.height }
      : undefined;
  });
};
const recordOf = (spec: SiteSpec) =>
  spec.source.origin === "questionnaire" ? spec.source.written : undefined;

const editSection = (
  spec: SiteSpec,
  id: string,
  change: (s: Section) => Section,
): SiteSpec => ({
  ...spec,
  pages: spec.pages.map((p) => ({
    ...p,
    sections: p.sections.map((s) => (s.id === id ? change(s) : s)),
  })),
});

describe("the record of what code wrote", () => {
  it("holds the photos' address and description, and no key when there are none", () => {
    expect(writtenRecord(withPhotos([A, B])).photos).toEqual([
      { url: A.url, alt: A.alt, width: A.width, height: A.height },
      { url: B.url, alt: B.alt, width: B.width, height: B.height },
    ]);
    expect(writtenRecord(withPhotos(undefined))).not.toHaveProperty("photos");
    expect(recordOf(written(withPhotos([A])))?.photos).toHaveLength(1);
    expect(recordOf(written(withPhotos(undefined)))).not.toHaveProperty(
      "photos",
    );
  });

  it("is a valid part of the spec, and a site without it is still valid", () => {
    expect(siteSpecSchema.safeParse(written(withPhotos([A]))).success).toBe(
      true,
    );
    expect(
      siteSpecSchema.safeParse(written(withPhotos(undefined))).success,
    ).toBe(true);
  });

  it("is taken from the previous answers for a site saved before, without changing anything else", () => {
    const site = written(withPhotos([A]));
    const { written: _w, ...bare } = site.source as Extract<
      SiteSpec["source"],
      { origin: "questionnaire" }
    >;
    void _w;
    const next = baselineSource(bare as SiteSpec["source"], withPhotos([A]));
    expect(next.origin === "questionnaire" && next.written?.photos).toEqual([
      { url: A.url, alt: A.alt, width: A.width, height: A.height },
    ]);
  });
});

describe("Edit Answers puts changed photos in the gallery", () => {
  it("adds, reorders and re-describes photos, and nothing else moves", () => {
    const before = written(withPhotos([A, B]));
    const b2 = { ...B, alt: "Fresh loaves on a rack" };
    const answers = withPhotos([b2, A, C]);
    const result = updatePhotos(withAnswers(before, answers), answers);
    expect(result.changed).toBe(true);
    expect(result.kept).toEqual([]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    expect(shown(result.spec)).toEqual([b2, A, C].map((p) => ({ ...p })));
    expect(gallerySection(result.spec)?.id).toBe(gallerySection(before)?.id);
    expect(all(result.spec).map((s) => s.id)).toEqual(
      all(before).map((s) => s.id),
    );
    expect(result.spec.navigation).toEqual(before.navigation);
    expect(result.spec.design).toEqual(before.design);
    expect(recordOf(result.spec)?.photos).toEqual(
      [b2, A, C].map(({ url, alt, width, height }) => ({
        url,
        alt,
        width,
        height,
      })),
    );
  });

  it("never removes a picture from the media library: a photo taken out stays stored and unused", () => {
    const before = written(withPhotos([A, B]));
    const answers = withPhotos([A]);
    const result = updatePhotos(withAnswers(before, answers), answers);
    expect(shown(result.spec)).toEqual([{ ...A }]);
    const urls = result.spec.mediaLibrary.map((m) =>
      m.kind === "image" ? m.url : "",
    );
    expect(urls).toContain(B.url);
    expect(result.spec.mediaLibrary.length).toBeGreaterThanOrEqual(
      before.mediaLibrary.length,
    );
  });

  it("adds a gallery to a site that had none, in the template's place, and removes it when every photo is taken out", () => {
    const before = written(withPhotos(undefined));
    expect(gallerySection(before)).toBeUndefined();
    const answers = withPhotos([A, B]);
    const added = updatePhotos(withAnswers(before, answers), answers);
    expect(added.changed).toBe(true);
    expect(shown(added.spec)).toEqual([{ ...A }, { ...B }]);
    const fresh = written(withPhotos([A, B]));
    // The same place a whole-site write gives it.
    expect(all(added.spec).map((s) => s.type)).toEqual(
      all(fresh).map((s) => s.type),
    );
    expect(siteSpecSchema.safeParse(added.spec).success).toBe(true);

    const none = withPhotos(undefined);
    const removed = updatePhotos(withAnswers(added.spec, none), none);
    expect(removed.changed).toBe(true);
    expect(gallerySection(removed.spec)).toBeUndefined();
    expect(removed.spec.galleries.map((g) => g.id)).not.toContain(
      PROOF_GALLERY_ID,
    );
    expect(recordOf(removed.spec)).not.toHaveProperty("photos");
    // The stored pictures stay in the library.
    expect(removed.spec.mediaLibrary.length).toBe(
      added.spec.mediaLibrary.length,
    );
    expect(siteSpecSchema.safeParse(removed.spec).success).toBe(true);
  });

  it("does nothing when the gallery already matches", () => {
    const answers = withPhotos([A, B]);
    const before = written(answers);
    const result = updatePhotos(before, answers);
    expect(result.changed).toBe(false);
    expect(result.spec).toBe(before);
    expect(result.kept).toEqual([]);
  });

  it("does not see a change in the order the database keeps an object's keys", () => {
    const answers = withPhotos([A, B]);
    const before = written(answers);
    const reordered = JSON.parse(
      JSON.stringify(before, (_k, v: unknown) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).reverse())
          : v,
      ),
    ) as SiteSpec;
    const result = updatePhotos(reordered, answers);
    expect(result.changed).toBe(false);
    expect(result.spec).toBe(reordered);
  });

  it("is the same result twice: running it again changes nothing", () => {
    const before = written(withPhotos([A]));
    const answers = withPhotos([A, B]);
    const once = updatePhotos(withAnswers(before, answers), answers);
    const twice = updatePhotos(once.spec, answers);
    expect(twice.changed).toBe(false);
  });

  it("reuses a picture already in the library instead of adding it again", () => {
    const before = written(withPhotos([A, B]));
    const answers = withPhotos([B, A]);
    const result = updatePhotos(withAnswers(before, answers), answers);
    expect(result.spec.mediaLibrary).toHaveLength(before.mediaLibrary.length);
  });

  it("gives a new photo an id no other picture has", () => {
    const before = written(withPhotos([A]));
    const taken = {
      ...before,
      mediaLibrary: [
        ...before.mediaLibrary,
        {
          id: "photo_2",
          kind: "image" as const,
          url: "/media/team.jpg",
          alt: "Team photo",
          width: 100,
          height: 100,
        },
      ],
    };
    const answers = withPhotos([A, B]);
    const result = updatePhotos(withAnswers(taken, answers), answers);
    const ids = result.spec.mediaLibrary.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.spec.mediaLibrary.find((m) => m.id === "photo_2")).toEqual(
      taken.mediaLibrary.find((m) => m.id === "photo_2"),
    );
    expect(shown(result.spec)).toEqual([{ ...A }, { ...B }]);
  });
});

describe("what the team changed by hand is kept, and said", () => {
  it("keeps a gallery the team re-ordered or re-described", () => {
    const site = written(withPhotos([A, B]));
    const gallery = site.galleries.find((g) => g.id === PROOF_GALLERY_ID)!;
    const by_hand: SiteSpec = {
      ...site,
      galleries: site.galleries.map((g) =>
        g.id === PROOF_GALLERY_ID
          ? { ...gallery, items: [...gallery.items].reverse() }
          : g,
      ),
    };
    const answers = withPhotos([A, B, C]);
    const result = updatePhotos(withAnswers(by_hand, answers), answers);
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual(["changed"]);
    expect(result.spec).toEqual(withAnswers(by_hand, answers));
  });

  it("keeps a description the team rewrote in the media library", () => {
    const site = written(withPhotos([A]));
    const by_hand: SiteSpec = {
      ...site,
      mediaLibrary: site.mediaLibrary.map((m) =>
        m.kind === "image" && m.url === A.url
          ? { ...m, alt: "Team's words" }
          : m,
      ),
    };
    const answers = withPhotos([A, B]);
    const result = updatePhotos(withAnswers(by_hand, answers), answers);
    expect(result.kept).toEqual(["changed"]);
    expect(shown(result.spec)[0]?.alt).toBe("Team's words");
    expect(shown(result.spec)).toHaveLength(1);
  });

  it("does not put back a gallery section the team deleted", () => {
    const site = written(withPhotos([A]));
    const by_hand: SiteSpec = {
      ...site,
      pages: site.pages.map((p) => ({
        ...p,
        sections: p.sections.filter((s) => s.type !== "gallery"),
      })),
    };
    const answers = withPhotos([A, B]);
    const result = updatePhotos(withAnswers(by_hand, answers), answers);
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual(["removed"]);
    expect(gallerySection(result.spec)).toBeUndefined();
  });

  it("leaves the gallery alone when another section of the team uses it", () => {
    const site = written(withPhotos([A]));
    const home = site.pages[0]!;
    const extra: Section = {
      id: "sec_home_gallery_again",
      type: "gallery",
      variant: "grid",
      content: { galleryId: PROOF_GALLERY_ID },
      media: [],
      visible: true,
    } as Section;
    const by_hand: SiteSpec = {
      ...site,
      pages: site.pages.map((p) =>
        p.id === home.id ? { ...p, sections: [...p.sections, extra] } : p,
      ),
    };
    const none = withPhotos(undefined);
    const result = updatePhotos(withAnswers(by_hand, none), none);
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual(["changed"]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  it("does not say anything when the answers did not change", () => {
    const site = written(withPhotos([A]));
    const by_hand = editSection(site, gallerySection(site)!.id, (s) => ({
      ...s,
      visible: false,
    }));
    const result = updatePhotos(by_hand, withPhotos([A]));
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual([]);
  });

  it("follows the answers in a gallery section the team hid or moved", () => {
    const site = written(withPhotos([A]));
    const by_hand = editSection(site, gallerySection(site)!.id, (s) => ({
      ...s,
      visible: false,
    }));
    const answers = withPhotos([A, B]);
    const result = updatePhotos(withAnswers(by_hand, answers), answers);
    expect(result.changed).toBe(true);
    expect(shown(result.spec)).toEqual([{ ...A }, { ...B }]);
    expect(gallerySection(result.spec)?.visible).toBe(false);
  });
});

describe("sites without a record, and a whole-site write", () => {
  it("a site with no record keeps everything it holds, and records what the answers say once they match", () => {
    const site = written(withPhotos([A, B]));
    const { written: _w, ...bare } = site.source as Extract<
      SiteSpec["source"],
      { origin: "questionnaire" }
    >;
    void _w;
    const old = { ...site, source: bare } as SiteSpec;
    const answers = withPhotos([A, B, C]);
    const result = updatePhotos(withAnswers(old, answers), answers);
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual(["changed"]);
  });

  it("takes a site made by P3.25b (photos, but no record) through the baseline of the previous answers", () => {
    const previous = withPhotos([A, B]);
    const site = written(previous);
    const { written: _w, ...bare } = site.source as Extract<
      SiteSpec["source"],
      { origin: "questionnaire" }
    >;
    void _w;
    const answers = withPhotos([A, B, C]);
    const based: SiteSpec = {
      ...site,
      source: {
        ...(baselineSource(bare as SiteSpec["source"], previous) as Extract<
          SiteSpec["source"],
          { origin: "questionnaire" }
        >),
        questionnaireAnswers: answers,
      },
    };
    const result = updatePhotos(based, answers);
    expect(result.changed).toBe(true);
    expect(shown(result.spec)).toEqual([A, B, C].map((p) => ({ ...p })));
  });

  it("a whole-site rewrite keeps the stored gallery, so it keeps the stored record too", () => {
    const stored = written(withPhotos([A, B]));
    const answers = withPhotos([A, B, C]);
    const storedNow = withAnswers(stored, answers);
    const fresh = written(answers);
    const { spec } = carryOverTeamWork(storedNow, fresh);
    // The stored media and galleries stay, so the record says what they hold.
    expect(shown(spec)).toEqual([A, B].map((p) => ({ ...p })));
    expect(recordOf(spec)?.photos).toEqual(
      [A, B].map(({ url, alt, width, height }) => ({
        url,
        alt,
        width,
        height,
      })),
    );
    // And Update Photos afterwards still follows the answers.
    const result = updatePhotos(spec, answers);
    expect(shown(result.spec)).toEqual([A, B, C].map((p) => ({ ...p })));
    expect(result.kept).toEqual([]);
  });

  it("the first write onto a site that holds only its answers records the photos it already shows", () => {
    const answers = withPhotos([A, B]);
    const starter = starterSpec(answers, {
      siteId: "pending",
      now: NOW,
      updatedBy: "user_1",
    });
    const { spec } = carryOverTeamWork(starter, written(answers));
    expect(recordOf(spec)?.photos).toHaveLength(2);
    expect(gallerySection(spec)).toBeDefined();
    const result = updatePhotos(spec, answers);
    expect(result.changed).toBe(false);
    expect(result.kept).toEqual([]);
  });

  it("a site that is not from the questionnaire is left alone", () => {
    const site = written(withPhotos([A]));
    const url: SiteSpec = {
      ...site,
      source: { origin: "url", sourceUrl: "https://example.com" },
    };
    const result = updatePhotos(url, withPhotos([A, B]));
    expect(result.changed).toBe(false);
    expect(result.spec).toBe(url);
  });
});
