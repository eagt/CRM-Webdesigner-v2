import {
  DEFAULT_TEMPLATE,
  PROOF_GALLERY_ID,
  findTemplate,
  mainButtonLink,
  sectionSchema,
  siteSpecSchema,
  type QuestionnaireAnswers,
  type Review,
  type Section,
  type SiteSpec,
  type WrittenRecord,
} from "@/spec";
import { contactDetails, reviewItems, socialLinks } from "./content";

/**
 * A changed answer reaches ONE part of a stored site, without a whole-site
 * rewrite. Pure: no API, no database, no clock.
 *
 * Four places hold values that code (never the AI) takes from the answers:
 * the contact section (email, phone, address, hours), the hero's and the call
 * to action's main button (the booking or shop link), the footer menu
 * (social links) and the reviews section (customer reviews, word for word). `source.written` records what code last put there. A value
 * is the answers' own, and follows them, only while the site still holds
 * exactly what was recorded; anything else was changed by the team and is
 * kept, and reported. No record (a site that was never written, or edited
 * before the record existed) means nothing can be told apart, so nothing is
 * overwritten: `baselineSource` takes the record from the previous answers
 * when the answers are edited, so an old site is covered from then on.
 *
 * The AI never sees a link, an address or an hour: these functions run after
 * it, and `promptAnswers` strips them before it.
 */

type Questionnaire = Extract<SiteSpec["source"], { origin: "questionnaire" }>;
const isQuestionnaire = (source: SiteSpec["source"]): source is Questionnaire =>
  source.origin === "questionnaire";

/** The value as text with every object's keys sorted: the database keeps keys in its own order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value ?? null, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );

const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/** What code puts in the site from these answers. */
export function writtenRecord(
  answers: QuestionnaireAnswers,
  buttonLinks?: readonly string[],
): WrittenRecord {
  return {
    contact: contactDetails(answers),
    social: socialLinks(answers),
    ...(buttonLinks?.length ? { buttonLinks: [...buttonLinks] } : {}),
    ...(reviewsOf(answers).length > 0
      ? { reviews: reviewsOf(answers).map(asRecord) }
      : {}),
    ...(photosOf(answers).length > 0 ? { photos: photosOf(answers) } : {}),
  };
}

type Photo = NonNullable<WrittenRecord["photos"]>[number];
/** The photos of the answers as the record holds them. */
const photosOf = (answers: QuestionnaireAnswers): Photo[] =>
  (answers.proof?.photos ?? []).map(({ url, width, height, alt }) => ({
    url,
    width,
    height,
    alt,
  }));

const reviewsOf = (answers: QuestionnaireAnswers): readonly Review[] =>
  answers.proof?.reviews ?? [];
const asRecord = ({ quote, name, role }: Review): Review => ({
  quote,
  name,
  ...(role ? { role } : {}),
});

/**
 * The source with a record of what the PREVIOUS answers wrote, for every part
 * of the record that is missing. Called when answers are saved over a site, so
 * the site's current values are not taken for the team's. A part that is there
 * is never replaced.
 */
export function baselineSource(
  source: SiteSpec["source"],
  previous: QuestionnaireAnswers,
): SiteSpec["source"] {
  if (!isQuestionnaire(source)) return source;
  const base = writtenRecord(
    previous,
    source.buttonLink ? [source.buttonLink] : undefined,
  );
  const written = { ...base, ...source.written };
  return same(written, source.written) ? source : { ...source, written };
}

/** What a focused update kept because the team had changed it. */
export type KeptDetail =
  "email" | "phone" | "address" | "hours" | "button" | "reviews";

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

export interface ButtonTargets {
  /** Ids of the stored pages that hold a contact section. */
  contactPageIds: ReadonlySet<string>;
  /** The links the buttons may still have been written from. */
  writtenLinks: ReadonlySet<string>;
}

type Target = {
  kind: string;
  pageId?: string;
  anchorId?: string;
  url?: string;
};

/** Which button targets the answers made, read from a stored site. */
export function buttonTargetsOf(stored: SiteSpec): ButtonTargets {
  const links = new Set<string>();
  if (isQuestionnaire(stored.source)) {
    if (stored.source.buttonLink) links.add(stored.source.buttonLink);
    for (const link of stored.source.written?.buttonLinks ?? []) {
      links.add(link);
    }
  }
  return {
    contactPageIds: new Set(
      stored.pages
        .filter((page) => page.sections.some((s) => s.type === "contact"))
        .map((page) => page.id),
    ),
    writtenLinks: links,
  };
}

/** True when the answers made this target, not the team (P3.24). */
export const isGeneratedTarget = (
  target: Target,
  generated: ButtonTargets,
): boolean =>
  (target.kind === "anchor" && target.anchorId === "contact") ||
  (target.kind === "page" &&
    generated.contactPageIds.has(target.pageId ?? "")) ||
  (target.kind === "external" && generated.writtenLinks.has(target.url ?? ""));

/** Where the contact section is from this section: its anchor, or its page. */
function contactTarget(stored: SiteSpec, section: Section): Target | undefined {
  const page = stored.pages.find((p) =>
    p.sections.some((s) => s.type === "contact"),
  );
  if (!page) return undefined;
  const here = stored.pages.find((p) =>
    p.sections.some((s) => s.id === section.id),
  );
  return here?.id === page.id
    ? { kind: "anchor", anchorId: "contact" }
    : { kind: "page", pageId: page.id };
}

const buttonLinksOn = (pages: SiteSpec["pages"]): Set<string> =>
  new Set(
    pages.flatMap((page) =>
      page.sections.flatMap((s) =>
        (s.type === "hero" || s.type === "cta") &&
        s.content.primaryButton?.target.kind === "external"
          ? [s.content.primaryButton.target.url]
          : [],
      ),
    ),
  );

// ---------------------------------------------------------------------------
// One section
// ---------------------------------------------------------------------------

export interface SectionUpdate {
  section: Section;
  /** The source with the record brought up to date. */
  source: SiteSpec["source"];
  /** What the team had changed, and so was not touched. */
  kept: KeptDetail[];
}

/**
 * The section a focused rewrite produced, with the answers' own values put
 * back in by code: the contact details of a contact section, the target of a
 * hero's or call to action's main button. Every other section is returned as
 * it is. `stored` is the site as stored (its answers may already be the new
 * ones), `section` the stored section with its new text.
 */
export function updateSectionFromAnswers(
  stored: SiteSpec,
  section: Section,
  answers: QuestionnaireAnswers,
): SectionUpdate {
  const none: SectionUpdate = { section, source: stored.source, kept: [] };
  if (!isQuestionnaire(stored.source)) return none;
  const source = stored.source;
  const record = source.written;

  if (section.type === "contact") {
    const now = contactDetails(answers);
    const was = record?.contact;
    const kept: KeptDetail[] = [];
    const content: Record<string, unknown> = { ...section.content };
    const next: NonNullable<WrittenRecord["contact"]> = { ...was };
    for (const key of ["email", "phone", "address", "hours"] as const) {
      const have = content[key];
      const want = now[key];
      if (same(have, want)) {
        setOrDrop(next, key, want);
      } else if (record && same(have, was?.[key])) {
        setOrDrop(content, key, want);
        setOrDrop(next, key, want);
      } else {
        kept.push(key);
      }
    }
    return {
      section: sectionSchema.parse({ ...section, content }),
      source: { ...source, written: { ...record, contact: next } },
      kept,
    };
  }

  if (section.type === "testimonials") {
    const wanted = reviewsOf(answers);
    const was = record?.reviews ?? [];
    const items = section.content.items;
    const done = (
      nextItems: typeof items,
      written: readonly Review[],
      kept: KeptDetail[],
    ): SectionUpdate => ({
      section: sectionSchema.parse({
        ...section,
        content: { ...section.content, items: nextItems },
      }),
      source: { ...source, written: withReviewRecord(record, written) },
      kept,
    });
    if (matches(items, wanted)) return done(items, wanted, []);
    if (wanted.length > 0 && matches(items, was)) {
      return done(followReviews(items, wanted), wanted, []);
    }
    // The team changed them (or none are left to show): kept, and said, when
    // the answers ask for something else.
    return { ...none, kept: same(wanted, was) ? [] : ["reviews"] };
  }

  if (section.type === "hero" || section.type === "cta") {
    const button = section.content.primaryButton;
    const to = contactTarget(stored, section);
    if (!button || !to) return none;
    const link = mainButtonLink(answers);
    const want: Target = link ? { kind: "external", url: link } : to;
    if (same(button.target, want)) return none;
    if (!isGeneratedTarget(button.target, buttonTargetsOf(stored))) {
      return { ...none, kept: ["button"] };
    }
    const next = sectionSchema.parse({
      ...section,
      content: {
        ...section.content,
        primaryButton: { ...button, target: want },
      },
    });
    // Forget a link no button has any more; remember the ones that are left.
    const pages = stored.pages.map((page) => ({
      ...page,
      sections: page.sections.map((s) => (s.id === next.id ? next : s)),
    }));
    const present = buttonLinksOn(pages);
    const known = [
      ...(source.buttonLink ? [source.buttonLink] : []),
      ...(record?.buttonLinks ?? []),
      ...(link ? [link] : []),
    ];
    const links = [...new Set(known)].filter((url) => present.has(url));
    const latest =
      link ??
      (source.buttonLink && links.includes(source.buttonLink)
        ? source.buttonLink
        : undefined);
    const { buttonLink: _old, written: _rec, ...rest } = source;
    void _old;
    void _rec;
    return {
      section: next,
      source: {
        ...rest,
        ...(latest ? { buttonLink: latest } : {}),
        written: {
          ...record,
          ...(links.length ? { buttonLinks: links } : {}),
        },
      },
      kept: [],
    };
  }
  return none;
}

function setOrDrop(target: object, key: string, value: unknown): void {
  const bag = target as Record<string, unknown>;
  if (value === undefined) delete bag[key];
  else bag[key] = value;
}

// ---------------------------------------------------------------------------
// The footer menu
// ---------------------------------------------------------------------------

export interface FooterUpdate {
  spec: SiteSpec;
  /** False when the footer and the record already matched: nothing to save. */
  changed: boolean;
  /** Labels of links the team had changed, left as they were. */
  kept: string[];
}

/**
 * The social links of the answers, in the footer menu. A link code wrote is
 * found by its recorded label and address: it is added, changed in place or
 * removed to follow the answers. A link the team added or edited is never
 * touched, and one with the same label or address is not added next to it.
 */
export function updateFooterLinks(
  stored: SiteSpec,
  answers: QuestionnaireAnswers,
): FooterUpdate {
  if (!isQuestionnaire(stored.source)) {
    return { spec: stored, changed: false, kept: [] };
  }
  const source = stored.source;
  const wanted = socialLinks(answers);
  // No record: the answers have not changed since the site was written.
  const recorded = source.written?.social ?? socialLinks(answers);
  const footer = [...stored.navigation.footer];
  const next: NonNullable<WrittenRecord["social"]> = [];
  const kept: string[] = [];

  for (const slot of ["facebook", "instagram", "other"] as const) {
    const was = recorded.find((r) => r.slot === slot);
    const want = wanted.find((w) => w.slot === slot);
    const index = was
      ? footer.findIndex(
          (l) =>
            l.target.kind === "external" &&
            l.label === was.label &&
            l.target.url === was.url,
        )
      : -1;
    const link = want && {
      label: want.label,
      target: { kind: "external" as const, url: want.url },
    };
    if (index >= 0) {
      if (link) {
        footer[index] = { ...footer[index], ...link };
        next.push(want);
      } else footer.splice(index, 1);
    } else if (want && link) {
      const clash = footer.find(
        (l) =>
          l.target.kind === "external" &&
          (l.label === want.label || l.target.url === want.url),
      );
      if (!clash) {
        footer.push(link);
        next.push(want);
      } else if (
        clash.label === want.label &&
        clash.target.kind === "external" &&
        clash.target.url === want.url
      ) {
        next.push(want);
      } else if (clash.label === want.label) {
        kept.push(want.label);
        if (was) next.push(was);
      }
    }
  }

  const written = { ...source.written, social: next };
  const spec = siteSpecSchema.parse({
    ...stored,
    navigation: { ...stored.navigation, footer },
    source: { ...source, written },
  });
  const changed = !same(spec, stored);
  return { spec: changed ? spec : stored, changed, kept };
}

// ---------------------------------------------------------------------------
// The reviews section
// ---------------------------------------------------------------------------

type Item = Extract<
  Section,
  { type: "testimonials" }
>["content"]["items"][number];

/** True when the items show exactly these reviews (a photo or video on an item is not a review's text). */
function matches(items: readonly Item[], reviews: readonly Review[]): boolean {
  return (
    items.length === reviews.length &&
    items.every((item, index) => {
      const review = reviews[index];
      return (
        review !== undefined &&
        item.quote === review.quote &&
        item.author === review.name &&
        (item.role ?? null) === (review.role ?? null)
      );
    })
  );
}

/** The reviews as items; the same item in the same place keeps its photo or video. */
function followReviews(
  old: readonly Item[],
  reviews: readonly Review[],
): Item[] {
  return reviewItems(reviews).map((item, index) => ({
    ...(old[index]?.avatar ? { avatar: old[index].avatar } : {}),
    ...(old[index]?.video ? { video: old[index].video } : {}),
    ...item,
  }));
}

/** The record with its reviews replaced, or with none when there are none. */
function withReviewRecord(
  record: WrittenRecord | undefined,
  reviews: readonly Review[],
): WrittenRecord {
  const { reviews: _old, ...rest } = record ?? {};
  void _old;
  return {
    ...rest,
    ...(reviews.length ? { reviews: reviews.map(asRecord) } : {}),
  };
}

/** What an update of the reviews left as it was: `changed` (edited), `removed` (deleted) or `own` (a section the team made). */
export type KeptReviews = "changed" | "removed" | "own";

export interface ReviewsUpdate {
  spec: SiteSpec;
  /** False when the section and the record already matched: nothing to save. */
  changed: boolean;
  kept: KeptReviews[];
}

/** A reviews section the answers made has the id the AI step gives: `sec_<page>_testimonials`. */
const isMade = (section: Section): boolean =>
  section.type === "testimonials" && /^sec_.+_testimonials$/.test(section.id);

/**
 * The customer reviews of the answers, in the reviews section, word for word
 * and without the AI. A section code made is changed, added or removed to
 * follow the answers, but only while it still shows what code put in (a photo
 * on a review does not count). One the team rewrote, deleted or made itself is
 * never touched, and said.
 */
export function updateReviews(
  stored: SiteSpec,
  answers: QuestionnaireAnswers,
): ReviewsUpdate {
  if (!isQuestionnaire(stored.source)) {
    return { spec: stored, changed: false, kept: [] };
  }
  const source = stored.source;
  const wanted = reviewsOf(answers);
  const was = source.written?.reviews ?? [];
  const sections = stored.pages.flatMap((page) => page.sections);
  const made = sections.find(isMade);
  const others = sections.filter(
    (s) => s.type === "testimonials" && s !== made,
  );
  let pages = stored.pages;
  let recorded: readonly Review[] = was;
  const kept: KeptReviews[] = [];

  if (made && made.type === "testimonials") {
    const items = made.content.items;
    if (matches(items, wanted)) {
      recorded = wanted;
    } else if (matches(items, was)) {
      if (wanted.length === 0) {
        pages = pages.map((page) => ({
          ...page,
          sections: page.sections.filter((s) => s.id !== made.id),
        }));
      } else {
        pages = pages.map((page) => ({
          ...page,
          sections: page.sections.map((s) =>
            s.id === made.id && s.type === "testimonials"
              ? {
                  ...s,
                  content: {
                    ...s.content,
                    items: followReviews(items, wanted),
                  },
                }
              : s,
          ),
        }));
      }
      recorded = wanted;
    } else if (!same(wanted, was)) {
      kept.push("changed");
    }
  } else if (wanted.length === 0) {
    recorded = [];
  } else if (!same(wanted, was)) {
    if (was.length > 0) kept.push("removed");
    else if (others.length > 0) kept.push("own");
    else {
      pages = addReviewsSection(stored, wanted);
      recorded = wanted;
    }
  }

  // Nothing to do: the section and the record are as they were.
  if (pages === stored.pages && same(recorded.map(asRecord), was)) {
    return { spec: stored, changed: false, kept };
  }
  const written = withReviewRecord(source.written, recorded);
  const next = siteSpecSchema.parse({
    ...stored,
    pages,
    source:
      source.written || Object.keys(written).length > 0
        ? { ...source, written }
        : source,
  });
  return { spec: next, changed: true, kept };
}

/** The pages with a reviews section on home, before the first section the template puts after it. */
function addReviewsSection(
  stored: SiteSpec,
  reviews: readonly Review[],
): SiteSpec["pages"] {
  const home = stored.pages.find((page) => page.slug === "") ?? stored.pages[0];
  if (!home) return stored.pages;
  const template = findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE;
  const order: readonly string[] = template.sectionOrder.home;
  const rank = (type: string) => {
    const index = order.indexOf(type);
    return index === -1 ? order.length : index;
  };
  const section = sectionSchema.parse({
    id: `sec_${home.slug || "home"}_testimonials`,
    type: "testimonials",
    variant: template.variants.testimonials,
    content: { items: reviewItems(reviews) },
    media: [],
    visible: true,
    anchorId: "testimonials",
  });
  const at = home.sections.findIndex(
    (s) => rank(s.type) > rank("testimonials"),
  );
  const sections = [...home.sections];
  sections.splice(at === -1 ? sections.length : at, 0, section);
  return stored.pages.map((page) =>
    page.id === home.id ? { ...page, sections } : page,
  );
}

// ---------------------------------------------------------------------------
// The photo gallery
// ---------------------------------------------------------------------------

/** What an update of the photos left as it was: `changed` (by the team) or `removed` (a gallery section the team deleted). */
export type KeptPhotos = "changed" | "removed";

export interface PhotosUpdate {
  spec: SiteSpec;
  /** False when the gallery and the record already matched: nothing to save. */
  changed: boolean;
  kept: KeptPhotos[];
}

type GalleryRef = Extract<Section, { type: "gallery" }>;
const isProofGallery = (s: Section): s is GalleryRef =>
  s.type === "gallery" && s.content.galleryId === PROOF_GALLERY_ID;
/** The gallery section code made on the home page has the id the AI step gives. */
const isMadeGallery = (s: Section): boolean =>
  isProofGallery(s) && /^sec_.+_gallery$/.test(s.id);

/** What the gallery shows now, in order: address, size and description. */
function shownPhotos(stored: SiteSpec): Photo[] {
  const gallery = stored.galleries.find((g) => g.id === PROOF_GALLERY_ID);
  return (gallery?.items ?? []).flatMap(({ mediaId }) => {
    const item = stored.mediaLibrary.find((m) => m.id === mediaId);
    return item?.kind === "image"
      ? [
          {
            url: item.url,
            width: item.width,
            height: item.height,
            alt: item.alt,
          },
        ]
      : [];
  });
}

const samePhotos = (a: readonly Photo[], b: readonly Photo[]): boolean =>
  a.length === b.length &&
  a.every(
    (photo, i) =>
      photo.url === b[i]?.url &&
      photo.alt === b[i]?.alt &&
      photo.width === b[i]?.width &&
      photo.height === b[i]?.height,
  );

/**
 * The photos a whole-site rewrite records. It keeps the stored media and
 * galleries, so the record stays the stored one. With none stored, the answers'
 * photos are recorded only when the gallery already shows them (a site just
 * made from the answers); otherwise nothing is, so a gallery that differs is
 * taken for the team's.
 */
export function photosRecordAfterRewrite(
  stored: SiteSpec,
  answers: QuestionnaireAnswers,
): Photo[] {
  const recorded = isQuestionnaire(stored.source)
    ? stored.source.written?.photos
    : undefined;
  if (recorded) return [...recorded];
  const wanted = photosOf(answers);
  return samePhotos(shownPhotos(stored), wanted) ? wanted : [];
}

function withPhotoRecord(
  record: WrittenRecord | undefined,
  photos: readonly Photo[],
): WrittenRecord {
  const { photos: _old, ...rest } = record ?? {};
  void _old;
  return { ...rest, ...(photos.length ? { photos: [...photos] } : {}) };
}

/**
 * The photos of the answers, in the gallery of the home page, without the AI.
 * Only references change: a picture taken out of the gallery stays in the media
 * library and in storage, and a picture already in the library is reused. A
 * gallery code made is changed, added or removed to follow the answers, but
 * only while it still shows what code put in. One the team re-ordered,
 * re-described or used in a section of its own, or whose section it deleted, is
 * never touched, and said.
 */
export function updatePhotos(
  stored: SiteSpec,
  answers: QuestionnaireAnswers,
): PhotosUpdate {
  const none: PhotosUpdate = { spec: stored, changed: false, kept: [] };
  if (!isQuestionnaire(stored.source)) return none;
  const source = stored.source;
  const wanted = photosOf(answers);
  const was = source.written?.photos ?? [];
  const current = shownPhotos(stored);
  const sections = stored.pages.flatMap((page) => page.sections);
  const made = sections.find(isMadeGallery);
  const hasGallery = stored.galleries.some((g) => g.id === PROOF_GALLERY_ID);
  const sayKept = (kind: KeptPhotos): PhotosUpdate => ({
    ...none,
    kept: same(wanted, was) ? [] : [kind],
  });

  const finish = (next: SiteSpec, recorded: readonly Photo[]): PhotosUpdate => {
    const written = withPhotoRecord(source.written, recorded);
    const spec = siteSpecSchema.parse({
      ...next,
      source:
        source.written || Object.keys(written).length > 0
          ? { ...source, written }
          : source,
    });
    return same(spec, stored) ? none : { spec, changed: true, kept: [] };
  };

  // Already what the answers say: only the record may be behind.
  if (samePhotos(current, wanted)) {
    if (wanted.length > 0 && !made) return sayKept("removed");
    return finish(stored, wanted);
  }
  // The team changed the gallery (or its pictures): not ours to replace.
  if (hasGallery ? !samePhotos(current, was) : was.length > 0) {
    return sayKept(hasGallery ? "changed" : "removed");
  }
  if (hasGallery && was.length > 0 && !made) return sayKept("removed");

  if (wanted.length === 0) {
    // A section of the team's own still points at the gallery: leave it.
    if (sections.some((s) => isProofGallery(s) && s !== made)) {
      return sayKept("changed");
    }
    return finish(
      {
        ...stored,
        galleries: stored.galleries.filter((g) => g.id !== PROOF_GALLERY_ID),
        pages: stored.pages.map((page) => ({
          ...page,
          sections: page.sections.filter((s) => s.id !== made?.id),
        })),
      },
      [],
    );
  }

  // Follow the answers: reuse a picture of the library, change the description
  // of one the gallery showed (it still held what code wrote), or add one.
  const library = [...stored.mediaLibrary];
  const ids = new Set(library.map((m) => m.id));
  const nextId = () => {
    let n = 1;
    while (ids.has(`photo_${n}`)) n += 1;
    ids.add(`photo_${n}`);
    return `photo_${n}`;
  };
  const shownIds = new Set(
    stored.galleries
      .find((g) => g.id === PROOF_GALLERY_ID)
      ?.items.map((i) => i.mediaId),
  );
  const items = wanted.map((photo) => {
    const exact = library.findIndex(
      (m) => m.kind === "image" && m.url === photo.url && m.alt === photo.alt,
    );
    if (exact >= 0) return { mediaId: library[exact].id };
    const same_ = library.findIndex(
      (m) => m.kind === "image" && m.url === photo.url && shownIds.has(m.id),
    );
    const item = library[same_];
    if (item?.kind === "image") {
      library[same_] = { ...item, alt: photo.alt };
      return { mediaId: item.id };
    }
    const id = nextId();
    library.push({
      id,
      kind: "image",
      url: photo.url,
      alt: photo.alt,
      width: photo.width,
      height: photo.height,
    });
    return { mediaId: id };
  });
  const galleries = hasGallery
    ? stored.galleries.map((g) =>
        g.id === PROOF_GALLERY_ID ? { ...g, items } : g,
      )
    : [...stored.galleries, { id: PROOF_GALLERY_ID, items }];
  return finish(
    {
      ...stored,
      mediaLibrary: library,
      galleries,
      pages: made ? stored.pages : addGallerySection(stored),
    },
    wanted,
  );
}

/** The pages with a gallery section on home, in the template's place for one. */
function addGallerySection(stored: SiteSpec): SiteSpec["pages"] {
  const home = stored.pages.find((page) => page.slug === "") ?? stored.pages[0];
  if (!home) return stored.pages;
  const template = findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE;
  const order: readonly string[] = template.sectionOrder.home;
  const rank = (type: string) => {
    const index = order.indexOf(type);
    return index === -1 ? order.length : index;
  };
  const section = sectionSchema.parse({
    id: `sec_${home.slug || "home"}_gallery`,
    type: "gallery",
    variant: template.variants.gallery,
    content: { galleryId: PROOF_GALLERY_ID },
    media: [],
    visible: true,
    anchorId: "gallery",
  });
  const sections = [...home.sections];
  const at = sections.findIndex((s) => rank(s.type) > rank("gallery"));
  sections.splice(at === -1 ? sections.length : at, 0, section);
  return stored.pages.map((page) =>
    page.id === home.id ? { ...page, sections } : page,
  );
}
